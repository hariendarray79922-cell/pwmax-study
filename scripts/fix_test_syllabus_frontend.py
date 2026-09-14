from pathlib import Path
p=Path('app/study/batches/[batchId]/page.tsx')
s=p.read_text()
needle='''    const controller = new AbortController();\n    syllabusController.current = controller;'''
insert='''    // Fast path: many PW test-list payloads already carry syllabus metadata.\n    // Use it before making another API request.\n    const raw: any = item.raw || {};\n    const nested = raw?.test || raw?.testDetails || raw?.testData || raw?.data || {};\n    const embeddedRaw = firstText(\n      syllabusValue(raw?.syllabusHtml),\n      syllabusValue(raw?.syllabus),\n      syllabusValue(raw?.testSyllabus),\n      syllabusValue(raw?.syllabusData),\n      syllabusValue(nested?.syllabusHtml),\n      syllabusValue(nested?.syllabus),\n      syllabusValue(nested?.testSyllabus),\n      syllabusValue(nested?.syllabusData)\n    );\n    const embeddedHtml = sanitizeDescription(embeddedRaw);\n    if (embeddedHtml) {\n      syllabusCache.current[item.id] = embeddedHtml;\n      setSyllabusModal({\n        open: true,\n        testId: item.id,\n        title: item.title,\n        loading: false,\n        html: embeddedHtml,\n        error: "",\n      });\n      return;\n    }\n\n    const controller = new AbortController();\n    syllabusController.current = controller;'''
count=s.count(needle)
if count!=1: raise SystemExit(f'expected one insertion point, found {count}')
s=s.replace(needle,insert,1)
p.write_text(s)
print('patched frontend syllabus fallback')
