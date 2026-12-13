# Smile sample backfill

This maintenance utility extracts a fourth face descriptor from an existing UBAID profile photo using the same face-api.js 0.22.2 model as enrollment. It does not write to the database.

Use only for people who already enrolled and authorized biometric processing. Supply a local `candidates.json` with did, nama, foto_url, sample_count, encrypted-template revision hash and decrypted three-sample base64 template; download their photos to `photos/<did>.jpg`. Never commit candidates, photos, model files or results.

Install the pinned dependencies with `npm ci`. Download the detector, tiny landmark and recognition models from the exact face-api.js 0.22.2 release into `models/`. Run `node backfill.cjs`. The output `backfill-results.json` contains sensitive descriptors and must remain outside git.

Only one sufficiently large, adequately lit and sharp face may be accepted. The descriptor must agree with at least two existing samples at distance <=0.5, have a robust score <=0.5 and exceed the next enrolled candidate by >=0.07. Non-UBAID photo sources are retained without conversion. Missing or uncertain matches remain at three samples.

Before applying accepted results, lock each original template and check its revision and the exact photo URL again. Back up the encrypted original and metadata into private.ubaid_face_smile_backfill_log. Append the 512-byte smile descriptor to the original 1536 bytes, encrypt again using the existing key, set sample_count=4 and update approved_at. Commit backup and update atomically. Verify original 1536 bytes are unchanged and every template has sample_count*512 bytes.

Canonical storage order: front, left, right, smile. Capture order: front, smile, left, right. Readers continue to accept both three and four samples.
