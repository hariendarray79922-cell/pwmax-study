from pathlib import Path
p=Path('app/study/page.tsx')
s=p.read_text()
old='<div className="study-announcement-message" dangerouslySetInnerHTML={{ __html: sanitizeDescription(item.message) }} />'
new='<div className="study-announcement-message">{item.message}</div>'
if old not in s:
    raise SystemExit('announcement message render anchor not found')
p.write_text(s.replace(old,new,1))
print('frontend follow-up build fix applied')
