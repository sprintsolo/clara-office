# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.3.5", "onnx==1.20.0", "pyyaml==6.0.3"]
# ///
import gzip
import hashlib
from pathlib import Path
from urllib.request import urlopen

import numpy
import onnx
import yaml
from onnx import TensorProto, helper, numpy_helper

PADDLE = "https://huggingface.co/PaddlePaddle"
DETECTOR = "PP-OCRv6_tiny_det_onnx/resolve/2ba1506c0380b8f0b03dd142459aac66d4421f6c"
READER = "korean_PP-OCRv5_mobile_rec_onnx/resolve/5c6f574b8e2230adf4287b33e736d71b9fabd28e"
FIND_TEXT = (f"{DETECTOR}/inference.onnx", "193bab7a04fca699a6c82e6abb5b81bdb28177f0abd4062552b04908dafb19f8")
READ_KOREAN = (f"{READER}/inference.onnx", "92f0b7785e64fc9090106a241cf4c1eb97472824558272751b88a2a4476d3a08")
SETTINGS = (f"{READER}/inference.yml", "f757fa1c40e99edcf27e9cce879b93eb2a51fa46f5ef39095689b8c37dd75998")
OUTPUT = Path(__file__).parents[1] / "ocr/models"
FEWEST_WEIGHTS_WORTH_HALVING = 1024
FIRST_FORMAT_WITH_FIXED_INITIALIZERS = 4


def download(source: tuple[str, str]) -> bytes:
    path, expected = source
    with urlopen(f"{PADDLE}/{path}") as response:
        data = response.read()
    actual = hashlib.sha256(data).hexdigest()
    if actual != expected:
        raise SystemExit(f"{path} has the SHA-256 {actual}, not {expected}")
    return data


def initializers_from_constants(graph: onnx.GraphProto) -> None:
    nodes = []
    for node in graph.node:
        if node.op_type == "Constant":
            graph.initializer.add().CopyFrom(node.attribute[0].t)
            graph.initializer[-1].name = node.output[0]
        else:
            nodes.append(node)
    del graph.node[:]
    graph.node.extend(nodes)


def halved(weights: onnx.TensorProto) -> onnx.TensorProto:
    return numpy_helper.from_array(numpy_helper.to_array(weights).astype(numpy.float16), f"{weights.name}_half")


def halve_weights(data: bytes) -> bytes:
    """The runtime widens the weights again when it loads the model."""
    model = onnx.load_from_string(data)
    model.ir_version = max(model.ir_version, FIRST_FORMAT_WITH_FIXED_INITIALIZERS)
    graph = model.graph
    initializers_from_constants(graph)
    casts = []
    for weights in graph.initializer:
        if weights.data_type == TensorProto.FLOAT and numpy.prod(weights.dims) >= FEWEST_WEIGHTS_WORTH_HALVING:
            name = weights.name
            weights.CopyFrom(halved(weights))
            casts.append(helper.make_node("Cast", [weights.name], [name], to=TensorProto.FLOAT))
    nodes = casts + list(graph.node)
    del graph.node[:]
    graph.node.extend(nodes)
    del graph.value_info[:]
    onnx.checker.check_model(model)
    return model.SerializeToString(deterministic=True)


def save(name: str, model: bytes) -> None:
    packed = gzip.compress(model, 9, mtime=0)
    (OUTPUT / name).write_bytes(packed)
    print(f"{name}: {len(model)} bytes, {len(packed)} packed")


letters = yaml.safe_load(download(SETTINGS))["PostProcess"]["character_dict"]
if not all(isinstance(letter, str) and len(letter) == 1 for letter in letters):
    raise SystemExit("The dictionary has an entry that is not one character")

OUTPUT.mkdir(parents=True, exist_ok=True)
save("find-text.onnx.gz", halve_weights(download(FIND_TEXT)))
save("read-korean.onnx.gz", halve_weights(download(READ_KOREAN)))
(OUTPUT / "letters.txt").write_text("\n".join(letters) + "\n", encoding="utf-8", newline="\n")
print(f"letters.txt: {len(letters)} characters")
