import { HEALTH_DEFINITIONS } from "./definitions/health";
import { ARCHITECTURE_DEFINITIONS } from "./definitions/architecture";
import { AGENT_DEFINITIONS } from "./definitions/agent";

export const TOOL_DEFINITIONS = [
	...HEALTH_DEFINITIONS,
	...ARCHITECTURE_DEFINITIONS,
	...AGENT_DEFINITIONS,
];
