# Broken fixtures

Not committed. `pipeline/tests/validate/test.sh` generates them at test time
with `pipeline/tests/validate/make_broken.py`, from the day-1 fixtures in
`fixtures/`: one full response per validate check, each with exactly one
deliberate defect. Expected outcomes are listed in
`pipeline/tests/validate/cases.tsv`.
