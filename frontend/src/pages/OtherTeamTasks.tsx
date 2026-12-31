import { useEffect, useEffectEvent, useState, type FormEvent } from "react";
import { BriefcaseBusiness, Check, Clock3, Plus, RefreshCw } from "lucide-react";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import { useProfile } from "../context/ProfileContext";
import { assignOtherTeamTask, completeOtherTeamTask, getOtherTeamMembers, getOtherTeamTasks, OTHER_TEAM_DOMAINS, type OtherTeamMember, type OtherTeamTask } from "../lib/otherTeamTasksApi";
import { formatDate, formatDateTime } from "../lib/dateFormat";
import "./otherTeamTasks.css";

const emptyForm = { title: "", description: "", domain: "", assignedTo: "", dueDate: "" };

export default function OtherTeamTasks() {
  const profile = useProfile();
  const isManager = profile.role === "admin" || profile.role === "manager";
  const [tasks, setTasks] = useState<OtherTeamTask[]>([]);
  const [members, setMembers] = useState<OtherTeamMember[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [filter, setFilter] = useState<"all" | "pending" | "completed">("all");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const load = useEffectEvent(async (silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const [taskRows, memberRows] = await Promise.all([
        getOtherTeamTasks(),
        isManager ? getOtherTeamMembers() : Promise.resolve([]),
      ]);
      setTasks(taskRows);
      setMembers(memberRows);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to load Other team tasks.");
    } finally {
      setLoading(false);
    }
  });

  useLiveRefresh(() => void load(true));
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      await assignOtherTeamTask({ ...form, dueDate: form.dueDate || undefined });
      setForm(emptyForm);
      setSuccess("Task assigned. The team member has been notified.");
      await load(true);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to assign this task.");
    } finally {
      setSaving(false);
    }
  };

  const markComplete = async (task: OtherTeamTask) => {
    setError("");
    setSuccess("");
    try {
      await completeOtherTeamTask(task.id);
      setSuccess("Task marked complete. Management has been notified.");
      await load(true);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update this task.");
    }
  };

  const visibleTasks = tasks.filter((task) => filter === "all" || task.status === filter);
  const pendingCount = tasks.filter((task) => task.status === "pending").length;
  const completedCount = tasks.length - pendingCount;

  return <div className="module-page other-team-tasks-page">
    <div className="page-heading-row">
      <div><span className="page-kicker">{isManager ? "TEAM MANAGEMENT" : "OTHER TEAM"}</span><h2>{isManager ? "Other Team Tasks" : "My Assigned Tasks"}</h2><p>{isManager ? "Assign daily work and follow task progress across the Other team." : "Review the tasks assigned to you and mark each one complete."}</p></div>
      <button type="button" className="secondary-button" onClick={() => void load()} disabled={loading}><RefreshCw size={16} /> Refresh</button>
    </div>
    {error && <div className="daily-report-error" role="alert">{error}</div>}
    {success && <div className="other-task-success" role="status">{success}</div>}
    {isManager && <section className="other-task-summary" aria-label="Task totals">
      <div><strong>{tasks.length}</strong><span>Total tasks</span></div>
      <div><strong>{pendingCount}</strong><span>Pending</span></div>
      <div><strong>{completedCount}</strong><span>Completed</span></div>
    </section>}
    <div className={`other-task-layout ${isManager ? "manager-task-layout" : ""}`}>
      {isManager && <section className="panel other-task-form-panel">
        <div className="panel-heading"><div><h3>Assign a task</h3><p>Send work to an active Other team member.</p></div><Plus size={18} /></div>
        <form className="other-task-form" onSubmit={submit}>
          <label>Task title<input required maxLength={120} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="What needs to be done?" /></label>
          <label>Assign to<select required value={form.assignedTo} onChange={(event) => { const member = members.find((item) => item.id === event.target.value); setForm((current) => ({ ...current, assignedTo: event.target.value, domain: member?.domain || "" })); }}><option value="">Choose a team member</option>{members.map((member) => <option key={member.id} value={member.id}>{member.fullName} · {member.email}</option>)}</select></label>
          <label>Domain<input required list="other-team-task-domains" maxLength={100} value={form.domain} onChange={(event) => setForm({ ...form, domain: event.target.value })} placeholder="Auto-filled from member, or type a domain" /><datalist id="other-team-task-domains">{OTHER_TEAM_DOMAINS.map((domain) => <option key={domain} value={domain} />)}</datalist></label>
          <label>Task details<textarea required maxLength={3000} rows={5} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Add the work instructions" /></label>
          <label>Due date<input type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} /></label>
          <button type="submit" className="primary-button" disabled={saving || !members.length}>{saving ? "Assigning..." : "Assign task"}</button>
          {!members.length && !loading && <p className="other-task-hint">No active Other team accounts are available.</p>}
        </form>
      </section>}
      <section className="panel other-task-list-panel">
        <div className="panel-heading"><div><h3>{isManager ? "Team task list" : "Tasks assigned to me"}</h3><p>{isManager ? `${pendingCount} pending · ${completedCount} completed` : "Tasks from your manager"}</p></div><BriefcaseBusiness size={18} /></div>
        <div className="other-task-filters" role="group" aria-label="Filter tasks">
          {([ ["all", "All"], ["pending", "Pending"], ["completed", "Completed"] ] as const).map(([value, label]) => <button key={value} type="button" className={filter === value ? "active" : ""} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}{value === "pending" ? ` (${pendingCount})` : ""}</button>)}
        </div>
        {loading ? <div className="workspace-empty">Loading tasks...</div> : visibleTasks.length ? <div className="other-task-list">{visibleTasks.map((task) => <article className="other-task-item" key={task.id}>
          <div className="other-task-item-head"><div><h4>{task.title}</h4>{task.domain && <span className="other-task-domain">{task.domain}</span>}{task.assignedTo && <span>{isManager ? `Assigned to ${task.assignedTo.fullName} · ${task.assignedTo.email}` : `Assigned by ${task.assignedBy?.fullName || "Manager"}`}</span>}</div><span className={`other-task-status ${task.status}`}>{task.status === "completed" ? "Completed" : "Pending"}</span></div>
          {task.description && <p className="other-task-description">{task.description}</p>}
          <div className="other-task-meta"><span><Clock3 size={14} /> Due {task.dueDate ? formatDate(task.dueDate) : "No due date"}</span><time>Assigned {formatDateTime(task.createdAt)}</time>{task.completedAt && <time>Completed {formatDateTime(task.completedAt)}</time>}</div>
          {!isManager && task.status === "pending" && <button type="button" className="secondary-button other-task-complete" onClick={() => void markComplete(task)}><Check size={16} /> Mark complete</button>}
        </article>)}</div> : <div className="other-task-empty"><strong>{filter === "all" ? "No tasks yet" : `No ${filter} tasks`}</strong><span>{isManager ? "Assign a task to get the Other team started." : "Your manager's assigned tasks will appear here."}</span></div>}
      </section>
    </div>
  </div>;
}
