export const ARCHITECTURE_DEFINITIONS = [
	{
		name: "get_layers",
		description: [
			"Retrieves defined architectural boundaries (layers) from config.",
			"Example: Use this to check if a 'Domain' layer is allowed to import from 'Infrastructure'.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				dir: {
					type: "string",
					description: "The directory path to analyze.",
				},
			},
		},
	},
	{
		name: "get_architecture_violations",
		description: [
			"Lists all dependencies that break defined layer boundaries.",
			"Example: Run this after a refactor to ensure no circular or forbidden dependencies were introduced.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				dir: {
					type: "string",
					description: "The directory path to analyze.",
				},
			},
		},
	},
	{
		name: "visualize_subgraph",
		description: [
			"Generates Mermaid diagram code for a file and its neighbors.",
			"Example: Use this to get an instant visual map of a module's dependencies.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				file: {
					type: "string",
					description: "The relative or absolute path of the file.",
				},
				dir: {
					type: "string",
					description: "The project directory.",
				},
			},
			required: ["file"],
		},
	},
	{
		name: "get_directory_context",
		description: "Architectural overview of a specific folder.",
		inputSchema: {
			type: "object",
			properties: {
				path: {
					type: "string",
					description: "The relative or absolute path of the directory.",
				},
				dir: {
					type: "string",
					description: "The project directory.",
				},
			},
			required: ["path"],
		},
	},
	{
		name: "find_cycles_for_file",
		description: "Lists circular dependency cycles for a file.",
		inputSchema: {
			type: "object",
			properties: {
				file: {
					type: "string",
					description: "The relative or absolute path of the file.",
				},
				dir: {
					type: "string",
					description: "The project directory.",
				},
			},
			required: ["file"],
		},
	},
	{
		name: "request_architecture_review",
		description: [
			"Runs a formal check against the project's architectural rules.",
			"Checks for layer violations, circular dependencies, and God File creation.",
			"Example: Call this before finishing a task to ensure you didn't break the architecture.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				dir: {
					type: "string",
					description: "The directory path to analyze.",
				},
			},
		},
	},
];
