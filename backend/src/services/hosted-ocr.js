import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import english from '@tesseract.js-data/eng'

// Run in-process on a bounded, server-rendered JPEG. Give every invocation a
// private WASM filesystem so concurrent requests never share a drawing.
export async function readScanText(image) {
    const { default: createEngine } = await import('tesseract.js-core/tesseract-core-lstm.wasm.js')
    const engine = await createEngine({ printErr: () => {} })
    const language = await readFile(path.join(english.langPath, '..', '4.0.0_best_int', 'eng.traineddata.gz'))
    engine.FS.writeFile('/eng.traineddata', gunzipSync(language))
    engine.FS.writeFile('/input', image)
    const api = new engine.TessBaseAPI()
    try {
        // LSTM recognition, sparse text segmentation for scattered drawing labels.
        if (api.Init(null, 'eng', 1, null) !== 0) throw new Error('OCR initialization failed')
        api.SetVariable('tessedit_pageseg_mode', '11')
        if (api.SetImageFile(1, 0) !== 0) throw new Error('OCR could not open the page image')
        const text = api.GetUTF8Text()
        return api.MeanTextConf() >= 55 ? text.trim() : ''
    } finally {
        api.End()
        engine.destroy(api)
    }
}
