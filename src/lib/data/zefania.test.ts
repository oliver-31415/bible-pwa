import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { BibleFormatError, parseZefania, parseZefaniaXml } from './zefania'

const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<XMLBIBLE biblename="Fallback Title">
  <INFORMATION>
    <title>Sample Translation</title>
    <identifier>SMP</identifier>
  </INFORMATION>
  <PROLOG>Ignored prologue text.</PROLOG>
  <BIBLEBOOK bnumber="1" bname="Genesis">
    <CHAPTER cnumber="1">
      <CAPTION vref="1">Opening Section</CAPTION>
      <VERS vnumber="1">First <STYLE css="font-style:italic">line</STYLE><NOTE type="n">dropped note</NOTE> one.</VERS>
      <VERS vnumber="2">Second<BR/>line <REMARK>skip</REMARK>two &amp; three.<XREF fscope="1" /></VERS>
      <VERS vnumber="2">Continued.</VERS>
    </CHAPTER>
  </BIBLEBOOK>
  <BIBLEBOOK bname="Jude">
    <CHAPTER>
      <CAPTION>Final Heading</CAPTION>
      <VERSE>Only <gr str="G1">word</gr> here.</VERSE>
    </CHAPTER>
  </BIBLEBOOK>
</XMLBIBLE>`

describe('ZefaniaParser', () => {
  it('parses Zefania XML with captions, inline tags, skipped subtrees, and duplicate verse joins', () => {
    const parsed = parseZefaniaXml(SAMPLE_XML)
    expect(parsed.title).toBe('Sample Translation')
    expect(parsed.identifier).toBe('SMP')
    expect(parsed.verses).toEqual([
      {
        translationId: 0,
        book: 1,
        chapter: 1,
        verse: 1,
        text: 'First line one.',
        paragraph: false,
        poetry: false,
      },
      {
        translationId: 0,
        book: 1,
        chapter: 1,
        verse: 2,
        text: 'Second line two & three. Continued.',
        paragraph: false,
        poetry: false,
      },
      {
        translationId: 0,
        book: 65,
        chapter: 1,
        verse: 1,
        text: 'Only word here.',
        paragraph: false,
        poetry: false,
      },
    ])
    expect(parsed.headings).toEqual([
      {
        translationId: 0,
        book: 1,
        chapter: 1,
        beforeVerse: 1,
        text: 'Opening Section',
        offset: -1,
      },
      {
        translationId: 0,
        book: 65,
        chapter: 1,
        beforeVerse: 1,
        text: 'Final Heading',
        offset: -1,
      },
    ])
  })

  it('falls back to biblename when INFORMATION title is absent', () => {
    const xml = `<XMLBIBLE biblename="Fallback"><BIBLEBOOK bnumber="43"><CHAPTER cnumber="3"><VERS vnumber="16">Text.</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>`
    const parsed = parseZefaniaXml(xml)
    expect(parsed.title).toBe('Fallback')
    expect(parsed.verses).toHaveLength(1)
  })

  it('parses a .zip archive holding a Zefania .xml', async () => {
    const zip = new JSZip()
    zip.file('META-INF/ignored.xml', '<ignored/>')
    zip.file('sample.xml', SAMPLE_XML)
    const bytes = await zip.generateAsync({ type: 'uint8array' })
    const parsed = await parseZefania(bytes)
    expect(parsed.title).toBe('Sample Translation')
    expect(parsed.verses).toHaveLength(3)
  })

  it('rejects invalid XML, empty files, and EPUB-like zips', async () => {
    expect(() => parseZefaniaXml('<OTHER/>')).toThrow(BibleFormatError)
    expect(() => parseZefaniaXml('<XMLBIBLE></XMLBIBLE>')).toThrow(BibleFormatError)

    const epubLike = new JSZip()
    epubLike.file('content.opf', '<package/>')
    const epubBytes = await epubLike.generateAsync({ type: 'uint8array' })
    await expect(parseZefania(epubBytes)).rejects.toThrow(BibleFormatError)

    const emptyZip = new JSZip()
    emptyZip.file('readme.txt', 'hello')
    const emptyBytes = await emptyZip.generateAsync({ type: 'uint8array' })
    await expect(parseZefania(emptyBytes)).rejects.toThrow(BibleFormatError)
  })
})
