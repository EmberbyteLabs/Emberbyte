# SPDX-License-Identifier: AGPL-3.0-only
"""Optional offline shape tests. Install jsonschema and openapi-spec-validator first."""
import json
from pathlib import Path
from jsonschema import Draft202012Validator
from openapi_spec_validator import validate


def load(filename):
    return json.loads(Path(__file__).with_name(filename).read_text(encoding="utf-8"))


def reject(validator, value):
    if validator.is_valid(value):
        raise ValueError("Unexpected schema match")


if __name__ == "__main__":
    api = load("openapi.json")
    schema = load("event.schema.json")
    vectors = load("vectors.json")
    validate(api)
    Draft202012Validator.check_schema(schema)
    event = Draft202012Validator(schema)
    records = [row["event"] for row in vectors["records"]]
    for item in records:
        event.validate(item)
        reject(event, dict(item, unsigned=True))
        for field in item:
            reject(event, {key: value for key, value in item.items() if key != field})
    for item in vectors["reject"][2:3] + vectors["reject"][4:6]:
        reject(event, item)
    # A modified body still has the right shape. The signature check must reject it.
    event.validate(vectors["reject"][0])

    def contract(name):
        return Draft202012Validator({"$ref": "#/components/schemas/" + name, "components": api["components"]})

    contract("PostBatch").validate({"events": records})
    reject(contract("PostBatch"), {"events": records * 7})
    # Shapes only. Changing the version invalidates the original signatures.
    private = [dict(item, version=1) for item in records]
    archive = contract("ArchivePage")
    page = {"events": private, "cursor": len(private), "more": False}
    archive.validate(page)
    archive.validate({"events": [], "cursor": 0, "more": False})
    reject(archive, dict(page, events=records))
    reject(archive, dict(page, events=private * 7))
    reject(contract("PostBatch"), {"events": private})
    contract("Bundle").validate({"format": "emberbyte-public-v1", "events": records})
    contract("RecordEnvelope").validate(vectors["envelope"])
    proof = vectors["demoRelease"]["proof"]
    reject(contract("ReleaseProof"), proof)
    contract("ReleaseContent").validate(json.loads(proof["content"]))
    print("OpenAPI 3.1, JSON Schema 2020-12 and offline fixtures passed.")
