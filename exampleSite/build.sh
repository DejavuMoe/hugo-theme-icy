#!/bin/sh
set -eu

if [ "${CF_PAGES_BRANCH:-master}" = "master" ]; then
  hugo --minify -s exampleSite --cleanDestinationDir
else
  hugo --minify -s exampleSite --cleanDestinationDir --baseURL "$CF_PAGES_URL/"
fi

node tools/protect/seal.mjs exampleSite/public
node tools/protect/verify.mjs exampleSite/public
