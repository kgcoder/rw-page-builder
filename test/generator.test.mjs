/*
RW Page Builder

Copyright (c) 2026 Karen Grigorian
Code licensed under the MIT License.

This software implements document types defined by the Reader's Web project.

Reader's Web document types are licensed under CC BY-ND 4.0 and are maintained externally.

For the official list of document types and specifications, see:
https://github.com/kgcoder/readers-web-specs
*/

// Round-trips the example pages: parse(example) -> generate -> the same page.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { parse } from '../generator/parse.js'
import { generate } from '../generator/generate.js'
import { createModel } from '../generator/model.js'
import { PAGE_FORMAT, VERSION } from '../generator/version.js'

const { DOMParser } = new JSDOM('').window

const example = name => readFileSync(new URL(`../examples/${name}`, import.meta.url), 'utf8')

// HTML comments are not part of the model, and the generator meta changes with every release.
const withoutComments = html => html.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<meta name="generator" content="RW Page Builder [^"]*">/, '<meta name="generator">')

for (const name of ['hdoc.html', 'cdoc.html', 'condoc.html']) {
    test(`round-trips examples/${name}`, () => {
        const html = example(name)
        const model = parse(html, DOMParser)
        assert.equal(withoutComments(generate(model)), withoutComments(html))
    })

    test(`parse(generate(model)) is stable for examples/${name}`, () => {
        const model = parse(example(name), DOMParser)
        assert.deepEqual(parse(generate(model), DOMParser), model)
    })
}

test('reads the fields of the HDOC example', () => {
    const model = parse(example('hdoc.html'), DOMParser)
    assert.equal(model.type, 'hdoc')
    assert.equal(model.header.author, 'Example Author')
    assert.equal(model.site.assetsUrl, '../dist/rw-reader-1/')
    assert.equal(model.site.theme, 'light')
    assert.equal(model.connections.length, 2)
    assert.ok(model.contentHtml.startsWith('<p>This page is an Embedded HDOC'))
})

test('reads the fields of the CONDOC example', () => {
    const model = parse(example('condoc.html'), DOMParser)
    assert.equal(model.type, 'condoc')
    assert.equal(model.mainUrl, 'http://localhost:8000/examples/hdoc.html')
    assert.deepEqual(model.connections[0].flinks, ['i:384;l:33;h:8bff02;e:dGQ=_p|x:400;y:110;r:8'])
})

test('keeps unknown hdoc-data, cdoc-data and condoc-data keys', () => {
    const hdoc = createModel('hdoc')
    hdoc.header.h1 = 'T'
    hdoc.extra = { 'removal-selectors': '.ad' }
    assert.deepEqual(parse(generate(hdoc), DOMParser).extra, { 'removal-selectors': '.ad' })

    const cdoc = createModel('cdoc')
    cdoc.header.h1 = 'C'
    cdoc.svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'
    cdoc.extra = { 'future-key': { a: 1 } }
    const reparsed = parse(generate(cdoc), DOMParser)
    assert.deepEqual(reparsed.extra, cdoc.extra)
    assert.equal(reparsed.svg, cdoc.svg)

    const condoc = createModel('condoc')
    condoc.header.h1 = 'N'
    condoc.mainUrl = 'https://example.com/a'
    condoc.extra = { 'future-key': 'x' }
    assert.deepEqual(parse(generate(condoc), DOMParser).extra, condoc.extra)
})

test('writes the CDOC data after #ui-root, as the Embedded CDOC spec describes', () => {
    const model = createModel('cdoc')
    model.header.h1 = 'My <Collage>'
    model.pageTitle = 'Ignored for a CDOC'
    model.republishingPolicy = 'do-not-republish'
    model.svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><text>a</text></svg>'
    model.connections = [{ url: 'https://example.com/p', title: 'P', flinks: ['p|x:1;y:2;r:3_i:0;l:1;h:00;e:YQ=='] }]
    const html = generate(model)

    const doc = new DOMParser().parseFromString(html, 'text/html')
    assert.equal(doc.title, 'My <Collage>')
    const script = doc.getElementById('cdoc-data')
    assert.ok(script)
    assert.ok(!doc.getElementById('CurrentDocumentMainDiv').contains(script))
    assert.ok(!doc.getElementById('ui-root').contains(script))
    assert.ok(!html.includes('cdoc-source'))
    assert.ok(html.includes('<\\/svg>') && html.includes('<\\/text>'))

    assert.deepEqual(JSON.parse(script.textContent), {
        forced: true,
        'republishing-policy': 'do-not-republish',
        svg: model.svg,
        connections: [{ url: 'https://example.com/p', title: 'P', flinks: ['p|x:1;y:2;r:3_i:0;l:1;h:00;e:YQ=='] }],
    })

    const reparsed = parse(html, DOMParser)
    assert.equal(reparsed.header.h1, 'My <Collage>')
    assert.equal(reparsed.republishingPolicy, 'do-not-republish')
    assert.deepEqual(reparsed.connections, model.connections)
})

test('writes the CONDOC data after #ui-root, as the Embedded CONDOC spec describes', () => {
    const model = createModel('condoc')
    model.header.h1 = 'Conns'
    model.description = 'D'
    model.mainUrl = 'https://example.com/a?b=1&c=2'
    const html = generate(model)

    const doc = new DOMParser().parseFromString(html, 'text/html')
    assert.equal(doc.title, 'Conns')
    const script = doc.getElementById('condoc-data')
    assert.ok(!doc.getElementById('ui-root').contains(script))
    assert.ok(doc.getElementById('MainDocDownloadLink'))
    assert.deepEqual(JSON.parse(script.textContent), { forced: true, description: 'D', main: 'https://example.com/a?b=1&c=2' })
})

test('escapes </script> inside the embedded data', () => {
    const model = createModel('hdoc')
    model.header.h1 = 'Has </script> in it'
    const html = generate(model)
    assert.equal(html.match(/<\/script>/g).length, 2) // the reader script tag and hdoc-data
    assert.equal(parse(html, DOMParser).header.h1, 'Has </script> in it')
})

test('writes the site head code before </head> and reads it back', () => {
    const model = createModel('hdoc')
    model.header.h1 = 'T'
    model.site.headCode = '<script async src="https://www.googletagmanager.com/gtag/js?id=G-X"></script>\n<script>gtag("js", new Date())</script>'
    const html = generate(model)
    const head = html.slice(0, html.indexOf('</head>'))
    assert.ok(head.includes(model.site.headCode))
    assert.equal(parse(html, DOMParser).site.headCode, model.site.headCode)

    model.site.headCode = '  '
    assert.ok(!generate(model).includes('rw-head-code'))
})

test('writes the proxy URL on the reader script tag and reads it back', () => {
    const model = createModel('hdoc')
    model.header.h1 = 'T'
    model.site.proxyUrl = 'https://proxy.example/rw-proxy?u={url}&s={source}'
    const html = generate(model)
    assert.ok(html.includes('data-proxy-url="https://proxy.example/rw-proxy?u={url}&amp;s={source}"'))
    assert.equal(parse(html, DOMParser).site.proxyUrl, model.site.proxyUrl)

    model.site.proxyUrl = ''
    assert.ok(!generate(model).includes('data-proxy-url'))
})

test('writes the direct origins on the reader script tag and reads them back', () => {
    const model = createModel('hdoc')
    model.header.h1 = 'T'
    model.site.directOrigins = 'https://bridge.example https://other.example'
    const html = generate(model)
    assert.ok(html.includes('data-direct-origins="https://bridge.example https://other.example"'))
    assert.equal(parse(html, DOMParser).site.directOrigins, model.site.directOrigins)

    model.site.directOrigins = '  '
    assert.ok(!generate(model).includes('data-direct-origins'))
})

test('writes the version and page format, and reads the format back', () => {
    const model = createModel('hdoc')
    model.header.h1 = 'T'
    const html = generate(model)
    assert.ok(html.includes(`<meta name="generator" content="RW Page Builder ${VERSION}">`))
    assert.ok(html.includes(`<meta name="rw-page-format" content="${PAGE_FORMAT}">`))
    assert.equal(parse(html, DOMParser).pageFormat, PAGE_FORMAT)
    assert.equal(parse(html.replace(`content="${PAGE_FORMAT}"`, 'content="7"'), DOMParser).pageFormat, 7)
})

test('pages without a format marker are format 1', () => {
    const html = example('hdoc.html').replace(/\s*<meta name="rw-page-format"[^>]*>/, '')
    assert.equal(parse(html, DOMParser).pageFormat, 1)
})

test('the version matches package.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    assert.equal(VERSION, pkg.version)
})
