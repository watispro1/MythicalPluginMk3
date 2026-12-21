export type PluginTemplateLanguage = "ts" | "esm" | "cjs";
export interface PluginTemplateOptions {
    readonly name: string;
    readonly language?: PluginTemplateLanguage;
    readonly description?: string;
    readonly version?: string;
}
export interface GeneratedFile {
    readonly path: string;
    readonly content: string;
}
/** Problems with the options, as readable sentences. Empty when they are fine. */
export declare function checkPluginTemplate(options: PluginTemplateOptions): string[];
export declare function pluginFileExtension(language?: PluginTemplateLanguage): string;
export declare function pluginFileName(name: string, language?: PluginTemplateLanguage): string;
export declare function pluginTestFileName(name: string, language?: PluginTemplateLanguage): string;
/** The plugin file for `options`. Throws an Error listing every problem when the options are bad. */
export declare function generatePluginSource(options: PluginTemplateOptions): string;
/** A node:test file that runs the generated plugin's command through the test harness. */
export declare function generatePluginTestSource(options: PluginTemplateOptions): string;
