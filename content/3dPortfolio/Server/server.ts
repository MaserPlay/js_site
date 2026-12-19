import { Content, Style } from "../../../server/content_class";
import type { Request } from "express";
import { cityViewOptions } from "./view-data";

export default class extends Content {
    override publicAssetDirectory(): string {
        return 'Public';
    }

    override async extendedOptions(_req: Readonly<Request>) {
        return cityViewOptions;
    }

    override style(_req: Readonly<Request>): Style {
        return Style.Fullscreen
    }
}