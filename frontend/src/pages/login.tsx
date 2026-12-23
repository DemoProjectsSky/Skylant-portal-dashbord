import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Lock } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { changeOwnPassword, clearSession, homeRouteFor, saveSession, signIn } from "../lib/authApi";
import { getToken } from "../lib/api";
import type { PortalProfile } from "../lib/roleApi";
import { queryClient } from "../lib/queryClient";
import "./login.css";

/**
 * The one login page for every employee. There is no role picker and no sign-up: accounts are created by an administrator,
 * and the server decides the role from the verified account. A person holding a temporary password is asked to choose their own
 * here (step "change") before being sent to their dashboard.
 */
export default function SkylantLogin() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Arriving from the app with ?changePassword=1 means a signed-in user still has a temporary password.
  const [step, setStep] = useState<"signin" | "change">(params.get("changePassword") && getToken() ? "change" : "signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(params.get("expired") ? "Your session has expired. Please sign in again." : "");

  const finish = (user: PortalProfile) => {
    queryClient.clear(); // a new login must never see the previous person's cached data
    navigate(homeRouteFor(user.role), { replace: true });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await signIn({ email, password });
      saveSession(response);
      if (response.user.must_change_password) { setCurrentPassword(password); setPassword(""); setStep("change"); return; }
      finish(response.user);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to sign in");
    } finally {
      setLoading(false);
    }
  };

  const submitNewPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (newPassword.length < 8) return setError("New password must be at least 8 characters.");
    if (newPassword !== confirmPassword) return setError("The two new passwords do not match.");
    setLoading(true);
    try {
      const result = await changeOwnPassword({ currentPassword, newPassword });
      if (!result.token || !result.user) throw new Error("Password changed. Please sign in again.");
      saveSession({ token: result.token, user: result.user });
      finish(result.user);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to change password");
    } finally {
      setLoading(false);
    }
  };

  const cancelChange = () => { clearSession(); queryClient.clear(); setStep("signin"); setCurrentPassword(""); setNewPassword(""); setConfirmPassword(""); setError(""); };

  return <main className="login-page">
    <div className="login-dots" style={{ backgroundImage: "radial-gradient(circle, rgba(23,59,122,.12) 1px, transparent 1px)", backgroundSize: "28px 28px", WebkitMaskImage: "radial-gradient(ellipse 70% 60% at 50% 38%, black 0%, transparent 72%)", maskImage: "radial-gradient(ellipse 70% 60% at 50% 38%, black 0%, transparent 72%)" }} />
    <div className="login-glow login-glow-top" style={{ background: "radial-gradient(circle at 30% 30%, rgba(37,99,235,.15), transparent 62%)" }} />
    <div className="login-glow login-glow-bottom" style={{ background: "radial-gradient(circle at 70% 70%, rgba(23,59,122,.12), transparent 60%)" }} />
    <section className="login-card">
      <div className="brand"><img src="/images/skylant-website-logo.jpeg" alt="Skylant Tech Solutions Pvt Ltd" className="skylant-logo" width={44} height={44} decoding="async" /><div className="brand-text"><div className="brand-name">Skylant</div><div className="brand-subtitle">TECH SOLUTIONS PVT LTD</div></div></div>
      {step === "signin" ? <>
        <h1 className="login-title">Welcome back</h1>
        <p className="login-subtitle">Sign in to your saved workspace</p>
        <form onSubmit={submit} className="login-form">
          <div className="form-group"><label htmlFor="email" className="field-label">Email</label><input id="email" type="email" inputMode="email" autoCapitalize="none" autoComplete="username" className="field-input" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" required /></div>
          <div className="form-group"><label htmlFor="password" className="field-label">Password</label><div className="password-wrapper"><input id="password" type={showPassword ? "text" : "password"} autoComplete="current-password" className="field-input password-input" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" required /><button type="button" className="password-toggle" onClick={() => setShowPassword((current) => !current)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff size={19} /> : <Eye size={19} />}</button></div></div>
          {error ? <div className="auth-error" role="alert">{error}</div> : null}
          <button type="submit" className="login-submit" disabled={loading}>{loading ? "PLEASE WAIT..." : "SIGN IN"}</button>
        </form>
        <p className="login-help">Forgot your password? Ask your administrator to reset it. You will receive a temporary password and choose a new one at your next sign-in.</p>
      </> : <>
        <h1 className="login-title">Choose a new password</h1>
        <p className="login-subtitle">Your account uses a temporary password. Set your own to continue.</p>
        <form onSubmit={submitNewPassword} className="login-form">
          {!currentPassword && <div className="form-group"><label htmlFor="current-password" className="field-label">Temporary password</label><input id="current-password" type="password" autoComplete="current-password" className="field-input" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></div>}
          <div className="form-group"><label htmlFor="new-password" className="field-label">New password</label><div className="password-wrapper"><input id="new-password" type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={8} className="field-input password-input" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="At least 8 characters" required /><button type="button" className="password-toggle" onClick={() => setShowPassword((current) => !current)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff size={19} /> : <Eye size={19} />}</button></div></div>
          <div className="form-group"><label htmlFor="confirm-password" className="field-label">Confirm new password</label><input id="confirm-password" type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={8} className="field-input" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required /></div>
          {error ? <div className="auth-error" role="alert">{error}</div> : null}
          <button type="submit" className="login-submit" disabled={loading}>{loading ? "PLEASE WAIT..." : "SAVE PASSWORD & CONTINUE"}</button>
        </form>
        <button type="button" className="auth-mode-toggle" onClick={cancelChange}>Cancel and sign out</button>
      </>}
      <div className="login-footer"><Lock size={14} className="security-icon" /><span className="security-label">SECURE PORTAL ACCESS</span></div>
    </section>
  </main>;
}