import { apiUrl } from "../lib/api";

/** Employee photo when one was uploaded, otherwise the initials as before. */
export default function Avatar({ photoUrl, initials, className = "avatar" }: { photoUrl?: string; initials: string; className?: string }) {
  if (photoUrl) return <img className={`${className} avatar-photo`} src={`${apiUrl}${photoUrl}`} alt="" />;
  return <div className={className}>{initials}</div>;
}