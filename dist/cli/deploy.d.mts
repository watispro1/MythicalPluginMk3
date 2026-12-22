import { type CommandDiff, type ReadableCommandRest, type RegistrationTarget } from "../registration.mjs";
export interface DiffDeployBaseOptions {
    readonly cwd: string;
    readonly paths?: readonly string[];
    readonly applicationId: string;
    readonly target: RegistrationTarget;
    readonly token?: string;
    readonly rest?: ReadableCommandRest;
}
export interface DeployOptions extends DiffDeployBaseOptions {
    readonly dryRun?: boolean;
    readonly force?: boolean;
}
export interface DiffResult {
    readonly ok: boolean;
    readonly diff: CommandDiff | null;
    readonly count: number;
    readonly error?: string;
}
export interface DeployResult {
    readonly ok: boolean;
    readonly registered: boolean;
    readonly dryRun: boolean;
    readonly count: number;
    readonly diff: CommandDiff | null;
    readonly error?: string;
}
export declare function diffRemoteCommands(options: DiffDeployBaseOptions): Promise<DiffResult>;
export declare function deployCommands(options: DeployOptions): Promise<DeployResult>;
export declare function formatDiffResult(result: DiffResult, scopeLabel: string): {
    readonly text: string;
    readonly stream: "stdout" | "stderr";
};
export declare function formatDeployResult(result: DeployResult, scopeLabel: string): {
    readonly text: string;
    readonly stream: "stdout" | "stderr";
};
