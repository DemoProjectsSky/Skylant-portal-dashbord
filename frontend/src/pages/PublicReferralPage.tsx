import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, LinkIcon, MapPin, ShieldAlert, Users } from "lucide-react";
import { ApiError } from "../lib/api";
import { getReferralContext, submitRegistration, trackReferralView, type ReferralPublicContext } from "../lib/referralApi";
import { Skeleton } from "../components/ui/Skeleton";
import "./publicReferral.css";

/** Same rule as the server: 10-digit Indian mobile, optional +91 / 0 prefix. Returns the clean number or null. */
function cleanMobile(value: string): string | null {
  let digits = value.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}
const initials = (name: string) => name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
const thisYear = new Date().getFullYear();
const YEARS = Array.from({ length: 9 }, (_, index) => thisYear - 2 + index);

type Form = { fullName: string; mobile: string; email: string; whatsappNumber: string; collegeName: string; course: string; graduationYear: string; city: string; message: string; website: string };
type Errors = Partial<Record<keyof Form, string>>;

function validate(form: Form): Errors {
  const errors: Errors = {};
  if (form.fullName.trim().length < 2) errors.fullName = "Please enter your full name.";
  if (!cleanMobile(form.mobile)) errors.mobile = "Enter a valid 10-digit mobile number.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) errors.email = "Enter a valid email address.";
  if (form.whatsappNumber.trim() && !cleanMobile(form.whatsappNumber)) errors.whatsappNumber = "Enter a valid 10-digit WhatsApp number.";
  if (!form.collegeName.trim()) errors.collegeName = "Please enter your college name.";
  if (!form.course.trim()) errors.course = "Please enter your course or branch.";
  if (!form.graduationYear) errors.graduationYear = "Choose your graduation year.";
  return errors;
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="invite-page">
    <header className="invite-brand"><img src="/images/skylant-website-logo.jpeg" alt="" width={36} height={36} /><strong>Skylant Tech Solutions Pvt Ltd</strong></header>
    <main className="invite-main">{children}</main>
    <footer className="invite-footer">© {thisYear} Skylant Tech Solutions Pvt Ltd</footer>
  </div>;
}

function Problem({ title, text, tone = "error" }: { title: string; text: string; tone?: "error" | "warn" }) {
  return <Shell><div className={`invite-problem ${tone}`} role="alert"><ShieldAlert size={34} /><h1>{title}</h1><p>{text}</p></div></Shell>;
}

export default function PublicReferralPage() {
  const { referralCode = "" } = useParams();
  const query = useQuery({ queryKey: ["invite", referralCode], queryFn: () => getReferralContext(referralCode), retry: (count, error) => !(error instanceof ApiError && error.status > 0 && error.status < 500) && count < 2, staleTime: 60_000 });
  const context = query.data;

  useEffect(() => { void trackReferralView(referralCode); }, [referralCode]); // counts one page view

  // Browser tab title + description (link previews for WhatsApp/Telegram come from the server-rendered meta tags).
  useEffect(() => {
    if (!context) { document.title = "Skylant Tech Solutions Pvt Ltd — Invitation"; return undefined; }
    document.title = `${context.sender.name} invited you to join ${context.group?.groupName ?? "Skylant Tech Solutions Pvt Ltd"}`;
    const tag = document.querySelector('meta[name="description"]') ?? Object.assign(document.head.appendChild(document.createElement("meta")), { name: "description" });
    tag.setAttribute("content", context.message.replace(/\s+/g, " ").slice(0, 200));
    return undefined;
  }, [context]);

  if (query.isLoading) return <Shell><div className="invite-card" role="status" aria-label="Loading invitation"><Skeleton height={200} radius={14} /><Skeleton width="50%" height={22} style={{ marginTop: 16 }} /><Skeleton height={90} style={{ marginTop: 12 }} /></div></Shell>;
  if (query.isError) {
    const error = query.error as ApiError;
    if (error.status === 410) return <Problem tone="warn" title={error.code === "REFERRAL_EXPIRED" ? "This invitation has expired" : "This invitation is no longer active"} text="Please ask the person who sent you this link for a new one." />;
    if (error.status === 404) return <Problem title="We couldn’t find this invitation" text="The link may be incomplete or mistyped. Please open it again from the original message, or ask for a new link." />;
    return <Problem tone="warn" title="Couldn’t load the invitation" text="Please check your internet connection and refresh the page." />;
  }
  return <InviteContent context={context!} code={referralCode} />;
}

function InviteContent({ context, code }: { context: ReferralPublicContext; code: string }) {
  const { sender, group } = context;
  const [form, setForm] = useState<Form>({ fullName: "", mobile: "", email: "", whatsappNumber: "", collegeName: group?.collegeName ?? "", course: "", graduationYear: "", city: "", message: "", website: "" });
  const [sameWhatsapp, setSameWhatsapp] = useState(true);
  const [errors, setErrors] = useState<Errors>({});
  const [touched, setTouched] = useState<Partial<Record<keyof Form, boolean>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState("");
  const [closed, setClosed] = useState<string | null>(null);
  const [done, setDone] = useState<{ name: string; progress: ReferralPublicContext["progress"] } | null>(null);
  const firstError = useRef<HTMLFormElement>(null);
  const progress = done?.progress ?? context.progress;

  const effective = useMemo(() => ({ ...form, whatsappNumber: sameWhatsapp ? "" : form.whatsappNumber }), [form, sameWhatsapp]);
  const set = (key: keyof Form, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (touched[key]) setErrors((current) => ({ ...current, [key]: validate({ ...effective, [key]: value })[key] }));
  };
  const blur = (key: keyof Form) => { setTouched((current) => ({ ...current, [key]: true })); setErrors((current) => ({ ...current, [key]: validate(effective)[key] })); };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setServerError("");
    const found = validate(effective);
    setErrors(found); setTouched({ fullName: true, mobile: true, email: true, whatsappNumber: true, collegeName: true, course: true, graduationYear: true });
    if (Object.keys(found).length) { (firstError.current?.querySelector("[aria-invalid='true']") as HTMLElement | null)?.focus(); return; }
    setSubmitting(true);
    try {
      const result = await submitRegistration({
        referralCode: code, fullName: form.fullName.trim(), mobile: cleanMobile(form.mobile)!, email: form.email.trim().toLowerCase(),
        whatsappNumber: sameWhatsapp ? undefined : cleanMobile(form.whatsappNumber) ?? undefined,
        collegeName: form.collegeName.trim(), course: form.course.trim(), graduationYear: Number(form.graduationYear),
        programInterested: group?.program, city: form.city.trim() || undefined, message: form.message.trim() || undefined, website: form.website,
      });
      setDone({ name: result.fullName, progress: result.progress });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      const api = error as ApiError;
      if (api.status === 410) setClosed(api.message);
      else setServerError(api.status === 409 ? "You have already registered with this mobile number or email. No need to register again!" : api.message);
    } finally { setSubmitting(false); }
  };

  if (closed) return <Problem tone="warn" title="Registrations are closed" text={closed} />;

  const field = (key: keyof Form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => <label className={`invite-field ${errors[key] ? "has-error" : ""}`}>
    <span>{label}</span>
    <input value={form[key]} onChange={(event) => set(key, event.target.value)} onBlur={() => blur(key)} aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? `err-${key}` : undefined} {...props} />
    {errors[key] && <em id={`err-${key}`} role="alert">{errors[key]}</em>}
  </label>;

  return <Shell>
    <article className="invite-card">
      {context.imageUrl && <img className="invite-hero" src={context.imageUrl} alt={`Invitation from ${sender.name}`} fetchPriority="high" decoding="async" />}
      <div className="invite-body">
        <div className="invite-sender">
          {sender.photoUrl ? <img src={sender.photoUrl} alt="" width={56} height={56} className="invite-photo" /> : <span className="invite-photo initials" aria-hidden="true">{initials(sender.name)}</span>}
          <div>
            <small>Invited by</small>
            <h1>{sender.name}</h1>
            <p>{[sender.role, group?.groupName].filter(Boolean).join(" · ")}</p>
          </div>
        </div>
        {(group?.collegeName || group?.city) && <p className="invite-where"><MapPin size={15} /> {[group?.collegeName, group?.city].filter(Boolean).join(", ")}</p>}
        <p className="invite-message">{context.message}</p>

        <div className="invite-progress">
          <div className="invite-progress-top"><span><Users size={15} /> {progress.registrations} of {progress.target} joined</span><strong>{progress.percent}%</strong></div>
          <div className="invite-bar" role="progressbar" aria-valuemin={0} aria-valuemax={progress.target} aria-valuenow={Math.min(progress.registrations, progress.target)} aria-label="Group registration progress"><i style={{ width: `${progress.percent}%` }} /></div>
        </div>
      </div>
    </article>

    {done ? <section className="invite-card invite-success" role="status">
      <CheckCircle2 size={44} />
      <h2>You’re registered, {done.name.split(" ")[0]}!</h2>
      <p>Thank you for joining. Our team will contact you soon with the next steps. Keep your phone nearby.</p>
    </section> : <form className="invite-card invite-form" onSubmit={(event) => void submit(event)} noValidate ref={firstError}>
      <h2>Register now</h2>
      <p className="invite-sub">It takes less than a minute. Fields marked * are required.</p>
      {serverError && <div className="invite-alert" role="alert">{serverError}</div>}
      <div className="invite-grid">
        {field("fullName", "Full name *", { autoComplete: "name", maxLength: 100 })}
        {field("mobile", "Mobile number *", { type: "tel", inputMode: "tel", autoComplete: "tel", placeholder: "10-digit number", maxLength: 16 })}
        {field("email", "Email *", { type: "email", inputMode: "email", autoComplete: "email", maxLength: 254 })}
        {field("collegeName", "College *", { autoComplete: "organization", maxLength: 150 })}
        {field("course", "Course / branch *", { placeholder: "e.g. B.Tech CSE", maxLength: 100 })}
        <label className={`invite-field ${errors.graduationYear ? "has-error" : ""}`}><span>Graduation year *</span>
          <select value={form.graduationYear} onChange={(event) => set("graduationYear", event.target.value)} onBlur={() => blur("graduationYear")} aria-invalid={Boolean(errors.graduationYear)}>
            <option value="">Select year</option>{YEARS.map((year) => <option key={year} value={year}>{year}</option>)}
          </select>{errors.graduationYear && <em role="alert">{errors.graduationYear}</em>}
        </label>
        {field("city", "City", { autoComplete: "address-level2", maxLength: 80 })}
      </div>
      <label className="invite-check"><input type="checkbox" checked={sameWhatsapp} onChange={(event) => setSameWhatsapp(event.target.checked)} /> My WhatsApp number is the same as my mobile number</label>
      {!sameWhatsapp && field("whatsappNumber", "WhatsApp number", { type: "tel", inputMode: "tel", maxLength: 16 })}
      <label className="invite-field"><span>Anything you’d like to tell us? (optional)</span><textarea rows={3} maxLength={1000} value={form.message} onChange={(event) => set("message", event.target.value)} /></label>
      <div className="invite-hp" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={form.website} onChange={(event) => set("website", event.target.value)} /></label></div>
      <button className="invite-submit" type="submit" disabled={submitting}>{submitting ? "Submitting…" : "Register"}</button>
      <p className="invite-privacy"><LinkIcon size={12} /> Your details are shared only with the Skylant team to contact you about this program.</p>
    </form>}
  </Shell>;
}