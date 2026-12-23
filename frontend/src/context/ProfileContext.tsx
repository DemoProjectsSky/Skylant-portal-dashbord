import { createContext, useContext } from "react";
import type { PortalProfile } from "../lib/roleApi";

/** The signed-in user, loaded once per session by the protected layout. */
export const ProfileContext = createContext<PortalProfile | null>(null);

export function useProfile(): PortalProfile {
  const profile = useContext(ProfileContext);
  if (!profile) throw new Error("useProfile must be used inside the protected layout");
  return profile;
}
