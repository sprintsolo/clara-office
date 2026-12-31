import { PDFDocument } from 'pdf-lib'
import { expect, test } from 'vitest'
import { hasHiddenLayers } from '../../../pdf/layers'
import { withLayers } from './pdfs'

const ONLY_IN_PRINT = '/Usage << /View << /ViewState /OFF >> /Print << /PrintState /ON >> >>'
const NAMES_WHOLE_FILE =
  '/Annots [<< /Type /Annot /Subtype /Widget /Rect [0 0 9 9] /V << /Reference [<< /Data 1 0 R >>] >> >>]'
const onAll = (policy: string) => `<< /Type /OCMD /OCGs [100 0 R 101 0 R] ${policy} >>`

test.each<[string, Parameters<typeof withLayers>[0], boolean]>([
  ['its layer is off', {}, true],
  ['no layer is off', { shown: '' }, false],
  ['only a layer that it does not have is off', { shown: '/OFF [101 0 R]' }, false],
  ['its layer is off as all are', { shown: '/BaseState /OFF' }, true],
  ['its layer alone is on', { shown: '/BaseState /OFF /ON [100 0 R]' }, false],
  ['one of the two layers that show it is on', { onPage: onAll('') }, false],
  ['one of the two layers that it needs is off', { onPage: onAll('/P /AllOn') }, true],
  ['it is seen while one of them is off', { onPage: onAll('/P /AnyOff') }, false],
  ['it is seen while all of them are off', { onPage: onAll('/P /AllOff') }, true],
  ['it is seen while its layer is not', { onPage: onAll('/VE [/Not 100 0 R]') }, false],
  ['it needs both of its layers', { onPage: onAll('/VE [/And 100 0 R 101 0 R]') }, true],
  ['its layer is off and has the name of an action', { called: 'A' }, true],
  ['its layer is for the print alone', { shown: '', usage: ONLY_IN_PRINT }, true],
  ['a layer beside its own is gone', { onPage: '<< /Type /OCMD /OCGs [100 0 R null] >>' }, true],
  [
    'only a layer that it does not have is off, and a signature names the whole file',
    { shown: '/OFF [101 0 R]', entries: NAMES_WHOLE_FILE },
    false,
  ],
])('a page hides something when %s: %#', async (_, layers, isHidden) => {
  expect(hasHiddenLayers(await PDFDocument.load(withLayers(layers)))).toBe(isHidden)
})
