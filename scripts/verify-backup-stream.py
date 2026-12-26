#!/usr/bin/env python3
"""Verify decrypted tar stream without extracting any SQL or printing row data.
Usage: gpg --decrypt archive.tar.gpg | python3 scripts/verify-backup-stream.py production
Use pipefail in the invoking shell; this check does NOT restore the DB.
"""
import hashlib
import json
import sys
import tarfile

EXPECTED={"roles.sql","schema.sql","data.sql"}
PROJECTS={"production":"ixczkhmvbjszgmlqznlk","qa":"mjyrzssdsxojbbahaome"}
def verify(stream, expected_project):
    with tarfile.open(fileobj=stream,mode="r|") as archive:
        manifest=None
        seen={}
        for m in archive:
            if not m.isfile():
                raise ValueError("Non-file member")
            if m.name=="manifest.json":
                if manifest is not None or seen or m.size>65536:
                    raise ValueError("Invalid manifest order or size")
                manifest=json.load(archive.extractfile(m))
                if manifest.get("format")!="supabase-cli-logical-parts-v1" or set(manifest.get("files",{}))!=EXPECTED:
                    raise ValueError("Unexpected manifest format")
                if manifest.get("project_ref")!=expected_project:
                    raise ValueError("Backup source does not match expected project")
                continue
            if manifest is None or m.name not in EXPECTED or m.name in seen or m.size<=0:
                raise ValueError("Unexpected archive member")
            h=hashlib.sha256()
            count=0
            f=archive.extractfile(m)
            for block in iter(lambda:f.read(1024*1024),b""):
                h.update(block)
                count+=len(block)
            if manifest["files"][m.name]!={"bytes":count,"sha256":h.hexdigest()}:
                raise ValueError("Integrity mismatch")
            seen[m.name]=count
        if manifest is None or set(seen)!=EXPECTED:
            raise ValueError("Incomplete logical backup")
    return "PASS encrypted logical archive contents (not database restore)"
if __name__=="__main__":
    try:
        if len(sys.argv)!=2 or sys.argv[1] not in PROJECTS:
            raise ValueError("Explicit expected source required")
        print(verify(sys.stdin.buffer,PROJECTS[sys.argv[1]]))
    except (ValueError,TypeError,KeyError,tarfile.TarError,OSError) as exc:
        print("FAIL backup integrity",file=sys.stderr)
        sys.exit(1)
