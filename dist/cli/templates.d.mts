import { type GeneratedFile } from "../pluginTemplate.mjs";
/** A safe npm package name from a directory or --name value. */
export declare function packageNameFrom(input: string): string;
/** First part of customIds: letters and digits only, like the framework default. */
export declare function prefixFromBotName(name: string): string;
export interface BotScaffoldOptions {
    readonly botName: string;
    readonly packageName: string;
}
/** Every file of a new bot project, relative to its folder. */
export declare function botScaffold(options: BotScaffoldOptions): GeneratedFile[];
