import { Request } from "express";
import { Content, Style } from "../../server/content_class";

// 3D version 2 of maserplay.ru: the floating garden of projects. Its pages (v2.ru.html, v2.en.html) and files beside
// this one are a static copy exported from the maserplay.ru repository (see README.md); the page shows the one in the
// visitor's language in a frame over the whole window.
export default class extends Content {
    style(_req: Readonly<Request>): Style {
        return Style.Bare
    }
    pageCacheControl(_req: Readonly<Request>): string {
        return "private, no-cache"
    }
    async extendedOptions(req: Readonly<Request>) {
        const locale = req.getLocale?.() === "en" ? "en" : "ru"
        const page = locale === "en" ? "v2.en.html" : "v2.ru.html"
        const input = req.query?.lang
        const supplied = (Array.isArray(input) ? input.find(Boolean) : input) || req.cookies?.lang
        const choice = supplied === "ru" || supplied === "en" ? locale : "auto"
        // Pass through garden preferences only. Never copy unrelated URL parameters into the frame.
        const params = new URLSearchParams()
        for (const name of ["lite", "season", "time", "celebrate", "lowFps", "motionRate", "mobileUltra", "perf", "adaptive"]) {
            const value = req.query?.[name]
            if (typeof value !== "string") continue
            const projectBirthday = name === "celebrate" && /^project:[a-zA-Z0-9._-]{1,64}$/.test(value)
            if (projectBirthday || /^[a-zA-Z0-9._-]{1,64}$/.test(value)) params.set(name, value)
        }
        for (const name of ["show_hidden", "only_github", "sort_by_descend"]) {
            const value = req.query?.[name]
            if (value === "true" || value === "false") params.set(name, value)
        }
        const sort = req.query?.sort_by
        if (sort === "created" || sort === "last_update" || sort === "name") params.set("sort_by", sort)
        const search = params.toString()
        return { v2Page: page + (search ? "?" + search : ""), v2Locale: locale, v2Choice: choice }
    }
    createdAt() {
        return new Date(2026, 9, 31)
    }
}
