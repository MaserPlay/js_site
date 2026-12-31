import { Request, Response } from 'express';

import * as fs from 'node:fs';

export enum Style {
    Standart,
    Fullscreen,
    // The page alone: no header, side panel, snow or footer around it (a full-window app such as version2).
    Bare
}
export const pageLayouts = {
    [Style.Standart]: {
        template: "../layouts/standard",
    },
    [Style.Fullscreen]: {
        template: "../layouts/fullscreen",
    },
    [Style.Bare]: {
        template: "../layouts/bare",
    },
} satisfies Record<Style, {
    template: string;
}>;

/** Required data for every rendered page; layout details are derived centrally. */
export interface PageOptions {
    name: string;
    description: string;
    styleOfPage: Style;
    is_content_file_exists: (file_name:string) => boolean;
}

/** Optional HTTP policy for a public asset. By default Express serves it normally. */
export interface PublicAssetCachePolicy {
    cacheControl?: string;
    etag?: string;
    lastModified?: boolean;
    /** Optional private pre-encoded representation of the same public asset. */
    encoded?: { file:string; encoding:"br"; contentType:string };
    varyEncoding?: boolean;
    /** Stop serving this asset (e.g. an obsolete content hash) with an HTTP error. */
    status?: number;
}

export function renderPage<T extends PageOptions>(response: Response, view: string, options: T): void {
    response.render(view, { ...options, 
        pageLayout: pageLayouts[options.styleOfPage]
    });
}

export interface IContent{
    name : Readonly<string>;
    mayShow(req: Readonly<Request>) : boolean | number;
    extendedOptions(req: Readonly<Request>) : Promise<object>;
    lastModification() : Date;
    createdAt() : Date;
    style(req: Readonly<Request>) : Style;
    fileExists(file_name:string) : boolean;
    publicAssetDirectory(): string | undefined;
    pageCacheControl(req: Readonly<Request>): string | undefined;
    publicAssetCachePolicy(req: Readonly<Request>, relativePath: string): Promise<PublicAssetCachePolicy | undefined>;
}
export class Content implements IContent{
    name : string;
    private lastModificationDate : Date | undefined
    private createdAtDate : Date | undefined
    constructor(name : Readonly<string>){
        this.name = name;
        if (this.lastModification().getTime() === 0 ||
            this.createdAt().getTime() === 0) {
            this.calcDates();
        }
    }
    mayShow(_req: Readonly<Request>){
        return true
    }
    async extendedOptions(_req: Readonly<Request>){
        return {}
    }
    createdAt(){
        return this.createdAtDate ?? new Date(0)
    }
    lastModification(){
        return this.lastModificationDate ?? new Date(0)
    }
    style(_req: Readonly<Request>): Style {
        return Style.Standart;
    }
    publicAssetDirectory(): string | undefined {
        return undefined;
    }
    pageCacheControl(_req: Readonly<Request>): string | undefined { return undefined; }
    async publicAssetCachePolicy(_req: Readonly<Request>, _relativePath: string): Promise<PublicAssetCachePolicy | undefined> {
        return undefined;
    }
    fileExists(file_name:string) {
        return fs.existsSync(`./content/${this.name}/${file_name}`)
    }
    protected isPc(req: Readonly<Request>){
        return !this.isPhone(req)
    }
    protected isPhone(req: Readonly<Request>){
        return req.get('User-Agent')!.match(/(iPhone|iPod|iPad|Android|BlackBerry)/)
    }
    private async calcDates() {
        try {
            const githubUri = `https://api.github.com/repos/MaserPlay/js_site/commits?path=content/${this.name}`
            console.log("")
            console.log(`Requesting to "${githubUri}"`)
            const githubCommitInfo = await fetch(githubUri);
            if (!githubCommitInfo.ok)
            {
                console.error(`Github sent an unsuccessful response to "${githubUri}" response.\n ${githubCommitInfo.status}\n${await githubCommitInfo.text() ?? ""}`)
                return
            }
            const data : GitHubCommits | undefined | any = await githubCommitInfo.json()
            if (!isGitHubCommits(data))
            {
                console.error(`Github sent not GitHubCommits to "${githubUri}" response.\n ${githubCommitInfo.status}\n${await githubCommitInfo.text() ?? ""}`)
                return
            }
            if (data.length > 0)
            {
                this.lastModificationDate = new Date(data[0].commit.committer.date)
                this.createdAtDate = new Date(data.at(-1)!.commit.committer.date)
            }
            console.log(`Last modification date of ${this.name} (from github) is ${this.lastModificationDate}`)
            console.log(`Creation date of ${this.name} (from github) is ${this.createdAtDate}`)
            console.log("")
        } catch (e) {
            console.error(e)
        }
    }
}
function isGitHubCommit(obj: any): obj is GitHubCommit {
    return obj && typeof obj === 'object' &&
        typeof obj.sha === 'string' &&
        typeof obj.node_id === 'string' &&
        typeof obj.commit === 'object' &&
        typeof obj.url === 'string' &&
        typeof obj.html_url === 'string' &&
        typeof obj.comments_url === 'string' &&
        // Можно добавить более детальные проверки для вложенных объектов
        // если это критично для вашего приложения
        Array.isArray(obj.parents);
}
function isGitHubCommits(data: any): data is GitHubCommits {
    return Array.isArray(data) && 
           (data.length === 0 || isGitHubCommit(data[0]));
}
