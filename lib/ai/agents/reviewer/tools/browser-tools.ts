import { PI_DIR } from "@/lib/ai/agents/reviewer/pi-runtime";

export const BROWSER_TOOLS = [
  "click",
  "fill",
  "get_attr",
  "snapshot",
  "wait_for_selector",
  "wait_for_text",
];

export const REVIEW_TOOLS = [
  ...BROWSER_TOOLS,
  "back",
  "press",
  "reload",
  "screenshot",
  "select",
  "set_viewport",
];
export const EVIDENCE_DIR = `${PI_DIR}/evidence`;
