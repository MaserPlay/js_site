// Public project metadata, fetched together with the existing screenshot catalog.
import { paintExhibitFooter } from './project-panel-surfaces.mjs';

const officialSite = 'https://maserplay.ru';

const labels = {
    about: ['City about project', 'About the project'],
    archive: ['City project archive', 'Archive'],
    created: ['City project created', 'Created'],
    updated: ['City project updated', 'Last updated'],
    full: ['City full description', 'Full description'],
    site: ['City project page', 'Project page'],
    links: ['City project links', 'Project links'],
} as const;

export type ProjectInfoLabels = { [K in keyof typeof labels]: string };

export function fallbackProjectInfoLabels(data: DOMStringMap | undefined): ProjectInfoLabels {
    return Object.fromEntries(Object.entries(labels).map(([field,[,fallback]]) =>
        [field,data?.[field] || fallback])) as ProjectInfoLabels;
}

export async function localizedProjectInfoLabels(fallback: ProjectInfoLabels): Promise<ProjectInfoLabels> {
    if (typeof __ !== 'function') return fallback;
    try {
        const batch = await __(Object.values(labels).map(([key]) => key));
        return Object.fromEntries(Object.entries(labels).map(([field,[key]]) => {
            const value = batch[key];
            return [field, value && value !== key && value !== '*'+key+'*' ? value : fallback[field as keyof ProjectInfoLabels]];
        })) as ProjectInfoLabels;
    } catch { return fallback; }
}

export type CityProjectInfo = {
    name: string;
    description: string;
    archived: boolean;
    created?: string;
    updated?: string;
    links: { label?: string; url: string }[];
};

const entities: Record<string,string> = { amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ' };
export function catalogDescription(value: unknown): string {
    if (typeof value !== 'string') return '';
    return value.slice(0,20000)
        .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'')
        .replace(/<\s*(?:br\b[^>]*|\/(?:p|li|div|h[1-6])\s*)>/gi,'\n')
        .replace(/<\/?[A-Za-z][^>]*>/g,'')
        .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi,(whole, code:string) => {
            if (code[0] !== '#') return entities[code.toLowerCase()] ?? whole;
            const hex = code[1]?.toLowerCase() === 'x';
            const cp = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
            return Number.isInteger(cp) && cp >= 32 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)
                ? String.fromCodePoint(cp) : whole;
        })
        .split(/\r?\n/).map(line => line.replace(/[ \t]+/g,' ').trim()).join('\n').replace(/\n{3,}/g,'\n\n').trim();
}

function urlFor(raw: unknown, projectPage = false): string | undefined {
    if (typeof raw !== 'string' || raw.length > 2000) return;
    try {
        const url = new URL(raw, officialSite);
        if (url.username || url.password || url.port || !['https:','http:'].includes(url.protocol)) return;
        if (projectPage && (url.hostname !== 'maserplay.ru' || !url.pathname.toLowerCase().startsWith('/project/'))) return;
        if (url.hostname === 'maserplay.ru') url.protocol = 'https:';
        if (url.protocol === 'https:') return url.href;
    } catch { /* malformed URL */ }
}

export function projectDisplayDate(input: unknown, locale: string): string | undefined {
    if (typeof input !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T.+(?:Z|[+-]\d{2}:\d{2}))?$/.test(input)) return;
    const date = new Date(input);
    if (!Number.isFinite(date.getTime())) return;
    const options = { dateStyle:'medium',timeZone:'UTC' } as const;
    try { return new Intl.DateTimeFormat(locale,options).format(date); }
    catch { return new Intl.DateTimeFormat('en',options).format(date); }
}

export function cityProjectInfo(data: unknown, project: string, locale: string): CityProjectInfo | undefined {
    if (!Array.isArray(data)) return;
    const row = data.find(item => typeof item?.technical_name === 'string' &&
        item.technical_name.toLowerCase() === project.toLowerCase());
    if (!row || row.hidden === true) return;
    const links: CityProjectInfo['links'] = [];
    const add = (value: unknown, label?: string, classic = false) => {
        const url = urlFor(value,classic);
        if (url && !links.some(l => l.url === url)) links.push({label,url});
    };
    add(row.project_Page, undefined, true);
    add(row.repository, 'GitHub');
    if (Array.isArray(row.distributions)) for (const item of row.distributions.slice(0,8)) {
        const label = typeof item?.platform === 'string' ? item.platform.trim().slice(0,40) : '';
        if (label) add(item.download_link,label);
    }
    return {
        name: typeof row.name === 'string' && row.name.trim() ? row.name.trim().slice(0,160) : project,
        archived: row.archived === true,
        description: catalogDescription(row.description),
        created: projectDisplayDate(row.created,locale),
        updated: projectDisplayDate(row.last_update,locale),
        links,
    };
}

export function paintProjectInfo(context: CanvasRenderingContext2D, width: number, height: number,
    info: CityProjectInfo, copy: ProjectInfoLabels): void {
    const x = width*.07, usable = width*.86;
    context.fillStyle = '#141d27'; context.fillRect(0,0,width,height);
    context.textAlign = 'left'; context.textBaseline = 'middle';
    const line = (value: string,y: number,fraction: number,weight = '',family = 'system-ui') => {
        let scale = Math.min(height*fraction,width*fraction*1.25);
        context.font = weight+scale+'px '+family;
        const measured = context.measureText(value).width;
        if (measured > usable) {
            scale *= usable/measured;
            context.font = weight+scale+'px '+family;
        }
        context.fillText(value,x,height*y);
    };
    context.fillStyle='#b9c5e1';
    line(info.archived ? copy.about + '  /  ' + copy.archive : copy.about,.085,.052,'700 ','monospace');
    context.fillStyle='#f0f3fb'; line(info.name,.18,.097,'700 ','Georgia, serif');
    context.fillStyle='#e8edf4';
    const maxLines=8, firstLine=.29, lineStep=.077;
    context.font = Math.min(height*.054,width*.059)+'px system-ui';
    const words=info.description.split(/\s+/).filter(Boolean);
    const excerpt:string[]=[];
    let part='';
    let consumed=0;
    for(const word of words) {
        const joined=part ? part+' '+word : word;
        if(part && context.measureText(joined).width>usable) {
            excerpt.push(part);
            if(excerpt.length===maxLines) break;
            part=word;
        } else part=joined;
        consumed++;
    }
    if(part && excerpt.length<maxLines) excerpt.push(part);
    if(consumed<words.length && excerpt.length) {
        let last=excerpt[excerpt.length-1];
        while(last && context.measureText(last+'…').width>usable) last=last.slice(0,-1).trimEnd();
        excerpt[excerpt.length-1]=last+'…';
    }
    excerpt.forEach((value,i)=>context.fillText(value,x,height*(firstLine+i*lineStep),usable));
    paintExhibitFooter(context,width,height,copy.full,'about');
}
