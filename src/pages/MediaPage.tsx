import { useCallback, useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Archive, BarChart3, ChevronRight, Paperclip, Plus, Trash2 } from "lucide-react";
import type { ContentItem, ContentMetricInput, SearchResult } from "../types";
import { call, WorkbenchError } from "../lib/api";
import { useSearchTarget } from "../lib/useSearchTarget";
import { RelatedTasks } from "../components/RelatedTasks";
import { useMutation } from "../lib/useMutation";
import { emptyContent } from "../lib/defaults";
import { shanghaiInput } from "../lib/calendar";
import { localDate, number } from "../lib/format";
import { Badge, Button, Card, ErrorBanner, Field, IconButton, Input, Modal, PageHeading, SectionHeader, Select, Textarea } from "../components/ui";

const stages: Array<{ id: ContentItem["status"]; label: string; tone: "neutral" | "blue" | "amber" | "green" }> = [
  { id: "idea", label: "灵感", tone: "neutral" }, { id: "planning", label: "待策划", tone: "blue" },
  { id: "creating", label: "制作中", tone: "amber" }, { id: "ready", label: "待发布", tone: "amber" },
  { id: "published", label: "已发布", tone: "green" }, { id: "review", label: "待复盘", tone: "blue" },
  { id: "archived", label: "已归档", tone: "neutral" },
];

export function MediaPage({ searchTarget }: { searchTarget?: SearchResult | null }) {
  const [items, setItems] = useState<ContentItem[]>([]);
  const [draft, setDraft] = useState<ContentItem | null>(null);
  const [metricFor, setMetricFor] = useState<ContentItem | null>(null);
  const [metric, setMetric] = useState<ContentMetricInput | null>(null);
  const [error, setError] = useState<WorkbenchError | null>(null);
  const { busy, mutate } = useMutation(setError);
  const boardRef = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => { try { setItems(await call("list_content_items")); setError(null); } catch (value) { setError(value as WorkbenchError); } }, []);
  useEffect(() => { void load(); }, [load]);

  useSearchTarget(searchTarget, "content", items, setDraft);
  async function saveItem() { if (!draft) return; await mutate(async () => { await call("upsert_content_item", { item: draft }); setDraft(null); await load(); }); }
  async function move(item: ContentItem) { const index = stages.findIndex((stage) => stage.id === item.status); const next = stages[Math.min(index + 1, stages.length - 1)]?.id ?? "review"; try { await call("upsert_content_item", { item: { ...item, status: next } }); await load(); } catch (value) { setError(value as WorkbenchError); } }
  async function archiveItem(item: ContentItem) { try { await call("upsert_content_item", { item: { ...item, status: "archived" } }); await load(); } catch (value) { setError(value as WorkbenchError); } }
  async function remove(item: ContentItem) { if (!window.confirm(`确认删除“${item.title}”？相关指标也会删除。`)) return; try { await call("delete_record", { kind: "content", id: item.id }); await load(); } catch (value) { setError(value as WorkbenchError); } }
  async function chooseAsset() { await mutate(async () => { const path = await open({ multiple: false }); if (path && draft) setDraft({ ...draft, assetPath: path }); }); }
  function showMetrics(item: ContentItem) { setMetricFor(item); setMetric({ contentId: item.id, recordedAt: new Date().toISOString(), views: item.views, likes: item.likes, comments: item.comments, saves: item.saves, followersDelta: 0 }); }
  async function saveMetric() { if (!metric) return; await mutate(async () => { await call("add_content_metric", { metric }); setMetric(null); setMetricFor(null); await load(); }); }

  return <div className="page media-page">
    {error && <ErrorBanner message={error.message} recovery={error.recovery} onDismiss={() => setError(null)} />}
    <PageHeading title="自媒体管理" description="整理选题、查看发布排期和手工记录的指标。" action={<Button onClick={() => setDraft(emptyContent())}><Plus size={16} />新增内容</Button>} />
    <div className="media-summary-grid">
      <Card><span>未归档内容</span><strong>{items.filter((item) => item.status !== "archived").length}</strong></Card>
      <Card><span>制作中</span><strong>{items.filter((item) => item.status === "creating").length}</strong></Card>
      <Card><span>待发布</span><strong>{items.filter((item) => item.status === "ready").length}</strong></Card>
      <Card><span>累计浏览</span><strong>{number(items.reduce((sum, item) => sum + item.views, 0), 0)}</strong><small>手动指标快照</small></Card>
    </div>
    <section className="module-section media-pipeline">
      <SectionHeader title="内容流程" action={<Select className="select stage-jump" aria-label="定位阶段" value="" onChange={(event) => {
        const board = boardRef.current;
        const column = document.getElementById(`media-stage-${event.currentTarget.value}`);
        if (board && column) board.scrollLeft += column.getBoundingClientRect().left - board.getBoundingClientRect().left;
      }}><option value="">定位阶段</option>{stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.label}</option>)}</Select>} />
      <div ref={boardRef} className="kanban-scroll" role="region" aria-label="内容流程看板，可横向滚动" tabIndex={0}><div className="kanban-board">
      {stages.map((stage) => {
        const stageItems = items.filter((item) => item.status === stage.id);
        return <section className="kanban-column" key={stage.id} id={`media-stage-${stage.id}`} aria-label={stage.label}><header><div><Badge tone={stage.tone}>{stage.label}</Badge><span>{stageItems.length}</span></div>{stage.id === "idea" && <IconButton className="lane-add" label="记录新灵感" onClick={() => setDraft(emptyContent())}><Plus size={15} /></IconButton>}</header><div className="kanban-items">
          {stageItems.map((item) => <Card className="content-card" key={item.id}><div className="content-card-head"><small>{item.platform} · {item.format}</small></div><button className="content-main" onClick={() => setDraft(item)} title="编辑内容"><h3>{item.title}</h3>{item.goal && <p>{item.goal}</p>}</button>{item.tags.length > 0 && <div className="tag-row">{item.tags.slice(0, 3).map((tag) => <span key={tag}>#{tag}</span>)}</div>}<div className="content-meta">{item.publishAt ? <time dateTime={item.publishAt}>{localDate(item.publishAt, "M月d日 HH:mm")}</time> : <span>未排期</span>}{item.assetPath && <button onClick={() => void call("open_saved_file", { path: item.assetPath! }).catch((value) => setError(value as WorkbenchError))} aria-label="打开素材" title="打开素材"><Paperclip size={14} /></button>}</div>{["published", "review"].includes(item.status) && <button className="metric-line" onClick={() => showMetrics(item)}><BarChart3 size={14} /> {number(item.views, 0)} 浏览 · {number(item.likes, 0)} 赞</button>}<footer>{!["review", "archived"].includes(item.status) && <button onClick={() => void move(item)}>推进 <ChevronRight size={14} /></button>}{item.status !== "archived" && <button onClick={() => void archiveItem(item)} aria-label="归档内容" title="归档内容"><Archive size={14} />{item.status === "review" ? "完成复盘并归档" : null}</button>}<button className="danger" onClick={() => void remove(item)} aria-label="删除内容" title="删除内容"><Trash2 size={14} /></button></footer></Card>)}
          {stageItems.length === 0 && <p className="kanban-empty">暂无内容</p>}
        </div></section>;
      })}
    </div></div></section>
    <Modal busy={busy} error={error} open={Boolean(draft)} onClose={() => setDraft(null)} title={draft?.id ? "编辑内容" : "记录新灵感"} size="lg" footer={<><Button variant="secondary" onClick={() => setDraft(null)}>取消</Button><Button onClick={() => void saveItem()}>保存内容</Button></>}>
      {draft && <div className="form-grid"><Field label="标题" className="span-2"><Input autoFocus value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.currentTarget.value })} placeholder="这个内容要讲什么？" /></Field><Field label="平台"><Select value={draft.platform} onChange={(event) => setDraft({ ...draft, platform: event.currentTarget.value })}><option>小红书</option><option>微信公众号</option><option>抖音</option><option>B站</option><option>知乎</option><option>视频号</option><option>其他</option></Select></Field><Field label="形式"><Select value={draft.format} onChange={(event) => setDraft({ ...draft, format: event.currentTarget.value })}><option>图文</option><option>短视频</option><option>长视频</option><option>文章</option><option>直播</option><option>播客</option></Select></Field><Field label="当前阶段"><Select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.currentTarget.value as ContentItem["status"] })}>{stages.map((stage) => <option value={stage.id} key={stage.id}>{stage.label}</option>)}</Select></Field><Field label="发布时间"><Input type="datetime-local" value={shanghaiInput(draft.publishAt)} onChange={(event) => setDraft({ ...draft, publishAt: event.currentTarget.value || null })} /></Field><Field label="内容目标" className="span-2"><Input value={draft.goal} onChange={(event) => setDraft({ ...draft, goal: event.currentTarget.value })} placeholder="希望帮助谁、带来什么结果？" /></Field><Field label="标签" className="span-2"><Input value={draft.tags.join(", ")} onChange={(event) => setDraft({ ...draft, tags: event.currentTarget.value.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean) })} placeholder="效率, 理财, 成长" /></Field><Field label="笔记与脚本" className="span-2"><Textarea rows={8} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.currentTarget.value })} placeholder="结构、要点、标题备选、复盘…" /></Field><Field label="本机素材" className="span-2"><div className="file-picker"><Input readOnly value={draft.assetPath ?? ""} placeholder="不复制文件，仅保存所选路径" /><Button type="button" variant="secondary" onClick={() => void chooseAsset()}>选择文件</Button></div></Field>{draft.id && <RelatedTasks kind="content" id={draft.id} title={draft.title} />}</div>}
    </Modal>
    <Modal busy={busy} error={error} open={Boolean(metric)} onClose={() => { setMetric(null); setMetricFor(null); }} title={`记录数据 · ${metricFor?.title ?? ""}`} footer={<><Button variant="secondary" onClick={() => setMetric(null)}>取消</Button><Button onClick={() => void saveMetric()}>保存快照</Button></>}>
      {metric && <div className="form-grid"><Field label="浏览量"><Input type="number" min="0" value={metric.views} onChange={(event) => setMetric({ ...metric, views: Number(event.currentTarget.value) })} /></Field><Field label="点赞"><Input type="number" min="0" value={metric.likes} onChange={(event) => setMetric({ ...metric, likes: Number(event.currentTarget.value) })} /></Field><Field label="评论"><Input type="number" min="0" value={metric.comments} onChange={(event) => setMetric({ ...metric, comments: Number(event.currentTarget.value) })} /></Field><Field label="收藏"><Input type="number" min="0" value={metric.saves} onChange={(event) => setMetric({ ...metric, saves: Number(event.currentTarget.value) })} /></Field><Field label="粉丝变化"><Input type="number" value={metric.followersDelta} onChange={(event) => setMetric({ ...metric, followersDelta: Number(event.currentTarget.value) })} /></Field><Field label="记录时间"><Input type="datetime-local" value={metric.recordedAt.slice(0, 16)} onChange={(event) => { if (event.currentTarget.value) setMetric({ ...metric, recordedAt: new Date(event.currentTarget.value).toISOString() }); }} /></Field></div>}
    </Modal>
  </div>;
}
