import type { Request } from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { type IContent } from './content_class';

const nestedContentNames = new Set<string>();
const contentClasses = loadContentClasses();
const publicAssetDirectories = contentClasses.then(classes => {
    // Nested projects default to Public even if their server module fails to load.
    const directories = new Map<string, string>([...nestedContentNames].map(name => [name, 'Public']));
    for (const [name, content] of classes) {
        const directory = content.publicAssetDirectory();
        if (directory) directories.set(name.toLowerCase(), directory);
    }
    return directories;
});

export async function getPublicAssetDirectory(name: string): Promise<string | undefined> {
    return (await publicAssetDirectories).get(name.toLowerCase());
}

/** Called once at startup, before the server begins accepting requests. */
export async function loadContentClasses() {
    const directory = path.resolve(__dirname, '../content');
    const entries = await fs.promises.readdir(directory, { withFileTypes: true });
    const contentClasses = new Map<string, IContent>();
    await Promise.all(
        entries.map(async (entry) => {
            if (!entry.isDirectory()) return;
            const root = path.join(directory, entry.name);
            const privateEntry = path.join(root, 'Server', 'server.js');
            const hasPrivateEntry = fs.existsSync(privateEntry);
            if (hasPrivateEntry) nestedContentNames.add(entry.name.toLowerCase());
            const file = hasPrivateEntry ? privateEntry : path.join(root, 'server.js');
            try {
                const instance: IContent = await fs.promises.access(file)
                    .then(async () => new (await import(file)).default(entry.name))
                contentClasses.set(entry.name, instance);
            } catch (error) {
                console.error(`Unable to load content ${entry.name}:`, error);
            }
        })
    )
    return contentClasses
}

export async function getContentClass(name: string): Promise<IContent | undefined> {
    return (await contentClasses).get(name);
}

export async function getContentEntries(): Promise<[string, IContent][]> {
    return [...(await contentClasses)];
}

export async function getVisibleContent(request: Request) {
    return (await getContentEntries()).filter(([name, content]) => {
        try { return content.mayShow(request) === true; }
        catch (error) { console.error(`Unable to check content ${name}:`, error); return false; }
    });
}

