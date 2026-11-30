/*
RW Page Builder

Copyright (c) 2026 Karen Grigorian
Code licensed under the MIT License.

This software implements document types defined by the Reader's Web project.

Reader's Web document types are licensed under CC BY-ND 4.0 and are maintained externally.

For the official list of document types and specifications, see:
https://github.com/kgcoder/readers-web-specs
*/

// parse(html) -> model. The inverse of generate(); also reads pages written by hand in the same format.
// DOMParserImpl is passed in so this works in Node (jsdom) as well as in the browser.
import { HEAD_CODE_END, HEAD_CODE_START } from './generate.js'
import { createModel } from './model.js'

const KNOWN_HDOC_KEYS = ['lang', 'forced', 'header', 'republishing-policy', 'panels', 'connections']
const KNOWN_CDOC_KEYS = ['forced', 'republishing-policy', 'svg', 'connections']
const KNOWN_CONDOC_KEYS = ['forced', 'description', 'main', 'connections']

export function parse(html, DOMParserImpl) {
    const Parser = DOMParserImpl || DOMParser
    const doc = new Parser().parseFromString(html, 'text/html')

    const cdocScript = doc.getElementById('cdoc-data')
    const condocScript = doc.getElementById('condoc-data')
    const hdocScript = doc.getElementById('hdoc-data')
    const titleEl = doc.querySelector('title')
    const title = titleEl ? titleEl.textContent : ''

    let model
    if (hdocScript) {
        model = createModel('hdoc')
        readHdoc(model, doc, hdocScript)
        model.pageTitle = title
    } else if (cdocScript || condocScript) {
        model = createModel(cdocScript ? 'cdoc' : 'condoc')
        readCdocOrCondoc(model, cdocScript || condocScript)
        // The page's <title> is the document's title (see the Embedded CDOC/CONDOC specs).
        model.header.h1 = title
    } else {
        throw new Error("This page doesn't contain a Reader's Web document (no hdoc-data, cdoc-data or condoc-data)")
    }

    const htmlEl = doc.documentElement
    if (model.type !== 'hdoc' || !model.lang) model.lang = htmlEl.getAttribute('lang') || ''
    model.pageFormat = readPageFormat(doc)

    readSiteSettings(model.site, doc)
    model.site.headCode = readHeadCode(html)
    return model
}

function readHdoc(model, doc, script) {
    let data
    try {
        data = JSON.parse(script.textContent)
    } catch (e) {
        throw new Error('hdoc-data is not valid JSON')
    }

    const header = data.header || {}
    model.lang = data.lang || ''
    model.header = { h1: header.h1 || '', author: header.author || '', date: header.date || '' }
    model.republishingPolicy = data['republishing-policy'] || ''
    model.panels = data.panels || {}
    model.connections = readConnections(data)
    model.extra = unknownKeys(data, KNOWN_HDOC_KEYS)

    const contentEl = doc.querySelector('.hdoc-content')
    model.contentHtml = contentEl ? contentEl.innerHTML.trim() : ''
}

function readCdocOrCondoc(model, script) {
    const id = script.getAttribute('id')
    let data
    try {
        data = JSON.parse(script.textContent)
    } catch (e) {
        throw new Error(id + ' is not valid JSON')
    }
    if (!data || typeof data !== 'object') throw new Error(id + ' is not a JSON object')

    if (model.type === 'cdoc') {
        model.svg = typeof data.svg === 'string' ? data.svg : ''
        model.republishingPolicy = data['republishing-policy'] || ''
    } else {
        model.mainUrl = typeof data.main === 'string' ? data.main : ''
        model.description = typeof data.description === 'string' ? data.description : ''
    }
    model.connections = readConnections(data)
    model.extra = unknownKeys(data, model.type === 'cdoc' ? KNOWN_CDOC_KEYS : KNOWN_CONDOC_KEYS)
}

function readConnections(data) {
    return (Array.isArray(data.connections) ? data.connections : []).map(con => ({
        url: con.url || '',
        title: con.title || '',
        flinks: Array.isArray(con.flinks) ? con.flinks.slice() : [],
    }))
}

function unknownKeys(data, known) {
    const extra = {}
    for (const key of Object.keys(data)) {
        if (known.indexOf(key) === -1) extra[key] = data[key]
    }
    return extra
}

// Pages written before the format was marked are format 1.
function readPageFormat(doc) {
    const meta = doc.querySelector('meta[name="rw-page-format"]')
    const format = meta ? parseInt(meta.getAttribute('content'), 10) : 1
    return format > 0 ? format : 1
}

// Read from the HTML text rather than the DOM, so the code comes back exactly as it was written.
function readHeadCode(html) {
    const start = html.indexOf(HEAD_CODE_START)
    if (start === -1) return ''
    const end = html.indexOf(HEAD_CODE_END, start)
    if (end === -1) return ''
    return html.slice(start + HEAD_CODE_START.length, end).trim()
}

function readSiteSettings(site, doc) {
    const scripts = doc.querySelectorAll('script[src]')
    for (const script of scripts) {
        const src = script.getAttribute('src')
        if (!/(^|\/)rw-reader\.js$/.test(src)) continue
        site.assetsUrl = src.slice(0, src.length - 'rw-reader.js'.length)
        site.fontSet = script.getAttribute('data-font-set') || 'default'
        site.commentsLabel = script.getAttribute('data-comments-label') || ''
        site.proxyUrl = script.getAttribute('data-proxy-url') || ''
        site.directOrigins = script.getAttribute('data-direct-origins') || ''
        break
    }

    const root = doc.getElementById('ui-root')
    const classes = root ? (root.getAttribute('class') || '').split(/\s+/) : []
    const themeClass = classes.find(c => c.indexOf('theme-') === 0)
    if (themeClass) site.theme = themeClass.slice('theme-'.length)
}
