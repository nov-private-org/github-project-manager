'use strict';
// Keep the SQL and JS predicates identical: old credential files, all atomic
// temporary names and socket/private-router directories must never enter blobs.
const MODEL_FILE='(^|/)model-routes[.]private[.]json([.][^/]*)?(/|$)';
const PRIVATE='(^|/)(model-routes[.]private[.]json([.][^/]*)?|private-router|[^/]*[.]private-router)(/|$)';
const isPrivateKey=key=>new RegExp(PRIVATE).test(String(key));
const isLegacyRouteKey=key=>new RegExp(MODEL_FILE).test(String(key));
module.exports={PRIVATE,MODEL_FILE,isPrivateKey,isLegacyRouteKey};
