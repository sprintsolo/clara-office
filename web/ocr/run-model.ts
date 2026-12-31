import type * as Ort from 'onnxruntime-web/wasm'
import type { Size } from './picture'

export interface Answer {
  data: Float32Array
  dims: readonly number[]
}

/** Runs a model on one picture and gives the memory of both tensors back. */
export async function runModel(
  ort: typeof Ort,
  model: Ort.InferenceSession,
  planes: Float32Array<ArrayBuffer>,
  { width, height }: Size,
): Promise<Answer> {
  const input = new ort.Tensor('float32', planes, [1, 3, height, width])
  const outputs = await model.run({ [model.inputNames[0]!]: input })
  const output = outputs[model.outputNames[0]!]!
  const answer = { data: output.data as Float32Array, dims: output.dims }
  input.dispose()
  output.dispose()
  return answer
}
