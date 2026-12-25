import type { Request } from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { type IContent } from './content_class';

const registry = loadContent();

async function loadContent() {
    const directory = path.resolve(__dirname, '../content');
    const entries = await fs.promises.readdir(directory, { withFileTypes: true });
    const classes = new Map<string, IContent>();
    const assetClasses = new Map<string, IContent>();
    const publicDirectories = new Map<string, string>();

    await Promise.all(entries.filter(entry => entry.isDirectory()).map(async ({ name }) => {
        const root = path.join(directory, name);
        const key = name.toLowerCase();
        const nestedEntry = path.join(root, 'Server', 'server.js');
        let file = path.join(root, 'server.js');
        if (fs.existsSync(nestedEntry)) {
            file = nestedEntry;
            // Keep private files closed even if importing the content class fails.
            publicDirectories.set(key, 'Public');
        }

        try {
            const content: IContent = new (await import(file)).default(name);
            const publicDirectory = content.publicAssetDirectory();
            if (publicDirectory) publicDirectories.set(key, publicDirectory);
            classes.set(name, content);
            assetClasses.set(key, content);
        } catch (error) {
            console.error(`Unable to load content ${name}:`, error);
        }
    }));
    return { classes, assetClasses, publicDirectories };
}

export async function getContentAssetAccess(name: string) {
    const { assetClasses, publicDirectories } = await registry;
    const key = name.toLowerCase();
    return { content: assetClasses.get(key), directory: publicDirectories.get(key) };
}

export async function getPublicAssetDirectory(name: string): Promise<string | undefined> {
    return (await registry).publicDirectories.get(name.toLowerCase());
}

export async function getContentClass(name: string): Promise<IContent | undefined> {
    return (await registry).classes.get(name);
}

export async function getContentEntries(): Promise<[string, IContent][]> {
    return [...(await registry).classes];
}

export async function getVisibleContent(request: Request) {
    return (await getContentEntries()).filter(([name, content]) => {
        try { return content.mayShow(request) === true; }
        catch (error) { console.error(`Unable to check content ${name}:`, error); return false; }
    });
}

