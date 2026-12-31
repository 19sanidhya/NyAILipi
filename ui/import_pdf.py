"""Temporary PDF page previews and embedded text using the installed PDFium runtime."""
import base64
from contextlib import closing
import io
import json
import math
from pathlib import Path
import sys
import pypdfium2 as pdfium


def import_pdf(source):
    pages, output_bytes = [], 0
    with pdfium.PdfDocument(source) as pdf:
        if not 1 <= len(pdf) <= 50:
            raise ValueError('PDFs must contain 1–50 pages. Split larger files before uploading.')
        for index in range(len(pdf)):
            with closing(pdf[index]) as page:
                width, height = page.get_size()
                if not all(math.isfinite(value) and value > 0 for value in (width,height)):
                    raise ValueError('The PDF has an invalid page size.')
                with closing(page.get_textpage()) as textpage:
                    text = textpage.get_text_bounded()
                with closing(page.render(scale=min(2,1600/max(width,height)))) as bitmap:
                    with bitmap.to_pil().convert('RGB') as image:
                        buffer = io.BytesIO()
                        image.save(buffer, format='JPEG', quality=88)
                image_bytes = buffer.getvalue()
                output_bytes += len(image_bytes) + len(text.encode('utf-8'))
                if output_bytes > 25 * 1024 * 1024:
                    raise ValueError('The PDF is too large to preview. Split it into smaller files.')
                pages.append({'image':base64.b64encode(image_bytes).decode('ascii'), 'text':text})
    return {'pages':pages}


if __name__ == '__main__':
    try:
        result = import_pdf(Path(sys.argv[1]))
    except Exception as error:
        result = {'error':str(error) or 'The PDF could not be opened. Check that it is not damaged or password protected.'}
    Path(sys.argv[2]).write_text(json.dumps(result, ensure_ascii=False), encoding='utf-8')
