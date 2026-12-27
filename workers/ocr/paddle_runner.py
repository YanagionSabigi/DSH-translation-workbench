"""Isolated PaddleOCR 3.x process. Run only with a verified local model pair."""
from __future__ import annotations

import json
from pathlib import Path
import sys


def main(root, profile, *images):
    from paddleocr import PaddleOCR

    engine = PaddleOCR(
        device="cpu", cpu_threads=4, enable_mkldnn=False,
        text_detection_model_name=profile+"_det", text_detection_model_dir=str(Path(root)/(profile+"_det")),
        text_recognition_model_name=profile+"_rec", text_recognition_model_dir=str(Path(root)/(profile+"_rec")),
        use_doc_orientation_classify=False, use_doc_unwarping=False, use_textline_orientation=False,
    )
    for image in images:
        # Submit exactly one image at a time. Preserve the provider's text, scores and polygons.
        result, = engine.predict(image)
        if Path(result["input_path"]).name != image:
            raise ValueError("OCR page mismatch")
        payload = {"image": image, "rec_texts": list(result["rec_texts"]),
                   "rec_polys": [poly.tolist() for poly in result["rec_polys"]],
                   "rec_scores": [float(v) for v in result["rec_scores"]]}
        with Path(image).with_suffix(".json").open("x", encoding="utf-8") as out:
            json.dump(payload, out, ensure_ascii=False, allow_nan=False)


if __name__ == "__main__":
    main(*sys.argv[1:])
