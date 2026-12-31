import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Copy, Plus, Search } from "lucide-react";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import Avatar from "../components/Avatar";
import { uploadShareImage } from "../lib/referralApi";
import { OTHER_TEAM_DOMAINS } from "../lib/teamDomains";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import { useToast } from "../components/ui/useToast";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { createAccount, getAuditLog, listAccounts, resetAccountPassword, setAccountActive, updateAccount, type AccountList, type AccountRow, type AuditRow, type ManagedRole } from "../lib/adminApi";
import "./groups.css"; // shared modal styles
import "./adminAccounts.css";

const ROLE_LABEL: Record<string, string> = { admin: "Administrator", manager: "Manager", sales_executive: "Sales Executive", other: "Other Team" };
const ACTION_LABEL: Record<string, string> = { account_created: "Account created", account_updated: "Account edited", account_deactivated: "Account deactivated", account_activated: "Account activated", password_reset: "Password reset" };
type FormState = { fullName: string; email: string; phone: string; role: ManagedRole; domain: string; password: string; photoUrl: string };
const EMPTY: FormState = { fullName: "", email: "", phone: "", role: "sales_executive", domain: "", password: "", photoUrl: "" };

/** Admin-only account management (routed at /admin/accounts). The API enforces admin-only access; this page only presents it. */
export default function AdminAccounts() {
  const toast = useToast();
  const [data, setData] = useState<AccountList>({ users: [], total: 0, page: 1, pages: 1 });
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [form, setForm] = useState<FormState>(EMPTY);
  const [editing, setEditing] = useState<AccountRow | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [credential, setCredential] = useState<{ name: string; email: string; password: string } | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "reset" | "deactivate" | "activate"; user: AccountRow } | null>(null);
  const [uploading, setUploading] = useState(false);
  const debouncedSearch = useDebouncedValue(search, 300);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const [list, log] = await Promise.all([listAccounts({ search: debouncedSearch, role, status, page }), getAuditLog().catch(() => [] as AuditRow[])]);
      setData(list); setAudit(log);
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : "Unable to load accounts."); }
    finally { setLoading(false); }
  }, [debouncedSearch, role, status, page]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);
  useLiveRefresh(() => void load(true));

  const openCreate = () => { setEditing(null); setForm(EMPTY); setFormError(""); setFormOpen(true); };
  const openEdit = (user: AccountRow) => { setEditing(user); setForm({ fullName: user.fullName, email: user.email, phone: user.phone, role: user.role as ManagedRole, domain: user.domain ?? "", password: "", photoUrl: user.photoUrl ?? "" }); setFormError(""); setFormOpen(true); };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true); setFormError("");
    try {
      if (editing) {
        await updateAccount(editing.id, { fullName: form.fullName, email: form.email, phone: form.phone, role: form.role, domain: form.domain, photoUrl: form.photoUrl });
        toast.success("Account updated");
      } else {
        const result = await createAccount({ fullName: form.fullName, email: form.email, phone: form.phone, role: form.role, domain: form.domain, photoUrl: form.photoUrl, ...(form.password ? { password: form.password } : {}) });
        toast.success("Account created");
        if (result.temporaryPassword) setCredential({ name: result.user.fullName, email: result.user.email, password: result.temporaryPassword });
      }
      setFormOpen(false); setForm(EMPTY);
      await load();
    } catch (requestError) { setFormError(requestError instanceof Error ? requestError.message : "Unable to save the account."); }
    finally { setSaving(false); }
  };

  const uploadPhoto = async (file?: File) => {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) { setFormError("Choose a PNG, JPG or WebP photo up to 2 MB."); return; }
    setUploading(true); setFormError("");
    try { const { url } = await uploadShareImage(file); setForm((current) => ({ ...current, photoUrl: url })); }
    catch (requestError) { setFormError(requestError instanceof Error ? requestError.message : "Unable to upload the photo."); }
    finally { setUploading(false); }
  };

  const runConfirmed = async () => {
    if (!confirm) return;
    setSaving(true);
    try {
      if (confirm.kind === "reset") {
        const result = await resetAccountPassword(confirm.user.id);
        if (result.temporaryPassword) setCredential({ name: confirm.user.fullName, email: confirm.user.email, password: result.temporaryPassword });
        toast.success("Password reset. Old sessions were signed out.");
      } else {
        await setAccountActive(confirm.user.id, confirm.kind === "activate");
        toast.success(confirm.kind === "activate" ? "Account activated" : "Account deactivated and signed out");
      }
      setConfirm(null);
      await load();
    } catch (requestError) { toast.error(requestError instanceof Error ? requestError.message : "Action failed"); setConfirm(null); }
    finally { setSaving(false); }
  };

  const copyPassword = async () => {
    if (!credential) return;
    try { await navigator.clipboard.writeText(credential.password); toast.success("Temporary password copied"); }
    catch { toast.error("Could not copy. Select the password and copy it manually."); }
  };

  const set = (key: keyof FormState) => (event: { target: { value: string } }) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const confirmText = confirm && ({
    reset: { title: "Reset password?", message: `A new temporary password will be generated for ${confirm.user.fullName}. Their current password stops working and they are signed out everywhere.`, label: "Reset password", danger: false },
    deactivate: { title: "Deactivate account?", message: `${confirm.user.fullName} will be signed out immediately and will not be able to sign in until you activate the account again.`, label: "Deactivate", danger: true },
    activate: { title: "Activate account?", message: `${confirm.user.fullName} will be able to sign in again.`, label: "Activate", danger: false },
  })[confirm.kind];

  return <>
    <div className="page-heading-row"><div><span className="page-kicker">ADMINISTRATION</span><h2>Account Management</h2><p>Create and manage employee logins. There is no public sign-up: only administrators can add people.</p></div><button className="primary-button" onClick={openCreate}><Plus size={16} /> Add employee</button></div>
    <section className="panel table-panel">
      <div className="acct-toolbar">
        <label className="table-search"><Search size={17} /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search name, email or mobile..." aria-label="Search accounts" /></label>
        <select className="acct-select" value={role} onChange={(event) => { setRole(event.target.value); setPage(1); }} aria-label="Filter by role"><option value="">All roles</option><option value="manager">Manager</option><option value="sales_executive">Sales Executive</option><option value="other">Other Team</option><option value="admin">Administrator</option></select>
        <select className="acct-select" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} aria-label="Filter by status"><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select>
      </div>
      {error ? <div className="daily-report-error">{error}</div> : null}
      <div className="table-scroll" style={{ margin: 0 }}>
        <table>
          <thead><tr><th>Employee</th><th>Role</th><th>Domain</th><th>Mobile</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead>
          <tbody>
            {loading ? <tr><td colSpan={7}><div className="empty-state"><strong>Loading...</strong></div></td></tr>
              : data.users.length ? data.users.map((user) => <tr key={user.id}>
                <td><div className="person-cell"><Avatar photoUrl={user.photoUrl} initials={user.fullName.slice(0, 1).toUpperCase()} /><div><strong>{user.fullName}</strong><span>{user.email}</span></div></div></td>
                <td><span className="acct-badge role">{ROLE_LABEL[user.role] ?? user.role}</span></td>
                <td>{user.role === "other" ? user.domain || "Not set" : "-"}</td>
                <td>{user.phone || "-"}</td>
                <td><span className={`acct-badge ${user.isActive ? "on" : "off"}`}>{user.isActive ? "Active" : "Inactive"}</span>{user.mustChangePassword && <span className="acct-badge pending" title="Has not set their own password yet">Password change pending</span>}</td>
                <td>{new Date(user.createdAt).toLocaleDateString()}</td>
                <td>{user.role === "admin" ? <span className="acct-note">Protected</span> : <div className="acct-actions">
                  <button onClick={() => openEdit(user)}>Edit</button>
                  <button onClick={() => setConfirm({ kind: "reset", user })}>Reset password</button>
                  {user.isActive ? <button className="danger" onClick={() => setConfirm({ kind: "deactivate", user })}>Deactivate</button> : <button onClick={() => setConfirm({ kind: "activate", user })}>Activate</button>}
                </div>}</td>
              </tr>) : <tr><td colSpan={7}><div className="empty-state"><strong>No accounts match</strong></div></td></tr>}
          </tbody>
        </table>
      </div>
      <div className="acct-pager"><span>{data.total} account{data.total === 1 ? "" : "s"}</span><div><button className="secondary-button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button><span>Page {data.page} of {data.pages}</span><button className="secondary-button" disabled={page >= data.pages} onClick={() => setPage((current) => current + 1)}>Next</button></div></div>
    </section>
    <section className="panel acct-audit"><h3>Recent account activity</h3>
      {audit.length ? <ul>{audit.map((row) => <li key={row.id}><strong>{ACTION_LABEL[row.action] ?? row.action}</strong><span>{row.target}</span><span>by {row.actor}</span><em>{new Date(row.createdAt).toLocaleString()}</em></li>)}</ul> : <p className="acct-note">No account activity yet.</p>}
    </section>

    {formOpen && <div className="modal-backdrop"><form className="group-modal compact-modal" onSubmit={save}>
      <div className="modal-head"><div><span className="page-kicker">ACCOUNT</span><h3>{editing ? "Edit employee" : "Add employee"}</h3></div><button type="button" className="icon-button" onClick={() => setFormOpen(false)} aria-label="Close">×</button></div>
      <div className="group-form-grid">
        <div className="full-field acct-photo">
          <Avatar className="avatar avatar-profile" photoUrl={form.photoUrl} initials={form.fullName.slice(0, 1).toUpperCase() || "?"} />
          <label>Employee photo (optional)<input type="file" accept="image/png,image/jpeg,image/webp" disabled={uploading} onChange={(event) => { void uploadPhoto(event.target.files?.[0]); event.target.value = ""; }} /></label>
          {form.photoUrl && <button type="button" className="secondary-button" onClick={() => setForm((current) => ({ ...current, photoUrl: "" }))}>Remove</button>}
        </div>
        <label>Full name<input required value={form.fullName} onChange={set("fullName")} maxLength={100} /></label>
        <label>Role<select value={form.role} onChange={set("role")}><option value="manager">Manager</option><option value="sales_executive">Sales Executive</option><option value="other">Other Team</option></select></label>
        {form.role === "other" && <label>Domain<input required list="other-team-domains" value={form.domain} onChange={set("domain")} placeholder="Choose or enter a domain" maxLength={100} /><datalist id="other-team-domains">{OTHER_TEAM_DOMAINS.map((domain) => <option key={domain} value={domain} />)}</datalist></label>}
        <label>Email<input required type="email" autoComplete="off" value={form.email} onChange={set("email")} /></label>
        <label>Mobile number<input required inputMode="tel" value={form.phone} onChange={set("phone")} placeholder="10-digit mobile" /></label>
        {!editing && <label className="full-field">Temporary password (optional)<input type="text" autoComplete="off" minLength={8} value={form.password} onChange={set("password")} placeholder="Leave empty to generate a secure one" /></label>}
        {!editing && <p className="acct-hint">The employee must choose their own password the first time they sign in.</p>}
      </div>
      {formError ? <div className="auth-error" role="alert" style={{ marginTop: 14 }}>{formError}</div> : null}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setFormOpen(false)}>Cancel</button><button type="submit" className="primary-button" disabled={saving || uploading}>{uploading ? "Uploading photo..." : saving ? "Saving..." : editing ? "Save changes" : "Create account"}</button></div>
    </form></div>}

    {credential && <div className="modal-backdrop"><div className="group-modal compact-modal" role="dialog" aria-modal="true" aria-labelledby="cred-title">
      <div className="modal-head"><div><span className="page-kicker">ONE-TIME PASSWORD</span><h3 id="cred-title">Temporary password for {credential.name}</h3></div></div>
      <p className="acct-note">Sign-in email: <strong>{credential.email}</strong></p>
      <div className="acct-cred"><code>{credential.password}</code><button className="secondary-button" onClick={() => void copyPassword()}><Copy size={15} /> Copy</button></div>
      <p className="acct-note">This password is shown only once and is never stored in readable form. Share it privately; the employee will be asked to choose a new one at first sign-in.</p>
      <div className="modal-actions"><button className="primary-button" onClick={() => setCredential(null)}>I have copied it — close</button></div>
    </div></div>}

    <ConfirmDialog open={Boolean(confirm)} title={confirmText?.title ?? ""} message={confirmText?.message ?? ""} confirmLabel={confirmText?.label} danger={confirmText?.danger} busy={saving} onConfirm={() => void runConfirmed()} onCancel={() => setConfirm(null)} />
  </>;
}