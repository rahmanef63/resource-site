import type { Metadata } from "next";
import { AgentBridge } from "@/components/agent-bridge";

// /preview is an internal demo surface iframed by slice/tour pages — never a
// search landing page. Keep it out of the index explicitly.
export const metadata: Metadata = {
  title: "Slice preview",
  description: "Interactive preview of a Rahman Resources slice demo.",
  robots: { index: false, follow: false },
};

// Every /preview surface (slice demos + the composed OS shells) gets the live
// model bridge. AgentBridge renders null and only wires the agentic seam; the
// /api/agent-stream route is the cost gate, so this is inert until a chat fires.
export default function PreviewLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <AgentBridge />
    </>
  );
}
