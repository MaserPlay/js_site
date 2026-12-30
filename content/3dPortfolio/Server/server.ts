import { Content, Style } from "../../../server/content_class";
import type { Request } from "express";
import { cityViewOptions, cityDebugRequest, cityStreetWalkRequest } from "./view-data";
import { cityAssetVersions, cityAssetCachePolicy } from './asset-cache';

export default class extends Content {
    override publicAssetDirectory(): string {
        return 'Public';
    }

    override pageCacheControl(): string { return 'private, no-cache'; }

    override publicAssetCachePolicy(req: Readonly<Request>, relativePath: string) {
        return cityAssetCachePolicy(req, relativePath);
    }

    override async extendedOptions(req: Readonly<Request>) {
        return { ...cityViewOptions, localCityUi:true, cityDebugPanel: cityDebugRequest(req.originalUrl), cityStreetWalk: cityStreetWalkRequest(req.originalUrl), assetVersionsJson: JSON.stringify(await cityAssetVersions()).replace(/</g, '\\u003c') };
    }

    override style(_req: Readonly<Request>): Style {
        return Style.Fullscreen
    }
}
