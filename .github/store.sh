#!/usr/bin/env bash
set -euo pipefail

item=dkafpfehocnaafipnkcmemkfpkfjkghp
[[ ${CWS_PUBLISHER_ID:?Missing publisher ID} =~ ^[A-Za-z0-9_-]+$ ]]
base=https://chromewebstore.googleapis.com
path="v2/publishers/$CWS_PUBLISHER_ID/items/$item"
request() {
  local response
  response=$(curl --silent --show-error --fail-with-body --max-time 90 \
    -H "Authorization: Bearer ${CWS_TOKEN:?Missing Google access token}" "$@") || {
      jq -c '.error | {code, status, message, details}' <<<"$response" >&2
      echo 'Store request failed. Check status before retrying.' >&2
      return 1
    }
  printf '%s\n' "$response"
}
status() {
  request "$base/$path:fetchStatus" | jq -e --arg item "$item" 'select(.itemId == $item)'
}

current=$(status)
jq '{publishedItemRevisionStatus,submittedItemRevisionStatus,lastAsyncUploadState,warned,takenDown}' <<<"$current" | tee -a "$GITHUB_STEP_SUMMARY"
[[ $MODE != status ]] || exit 0
jq -e '(.takenDown or .warned or (.lastAsyncUploadState == "IN_PROGRESS")) | not' <<<"$current" >/dev/null || {
  echo 'Resolve the store warning, takedown or unfinished upload first.' >&2
  exit 1
}

publish=DEFAULT_PUBLISH
case "$MODE" in
  publish-approved)
    jq -e --arg v "$VERSION" '.submittedItemRevisionStatus |
      .state == "STAGED" and ([.distributionChannels[].crxVersion] | unique) == [$v]' <<<"$current" >/dev/null || {
      echo 'The requested version is not staged for publication.' >&2
      exit 1
    }
    ;;
  stage-for-review|publish-on-approval)
    if [[ -n ${REPLACE_PENDING:-} ]]; then
      jq -e --arg old "$REPLACE_PENDING" --arg new "$VERSION" '
        def parts: split(".") | map(tonumber) | . + [0,0,0] | .[:4];
        .submittedItemRevisionStatus | .state == "PENDING_REVIEW" and
        ([.distributionChannels[].crxVersion] | unique) == [$old] and
        ($old | parts) < ($new | parts)
      ' <<<"$current" >/dev/null || { echo 'Pending version does not match or replacement is not newer.' >&2; exit 1; }
      request --json '{}' "$base/$path:cancelSubmission"
      current=$(status)
    fi
    jq -e --arg v "$VERSION" '
      def parts: split(".") | map(tonumber) | . + [0,0,0] | .[:4];
      ((.submittedItemRevisionStatus.state // "none") | IN("none", "CANCELLED", "REJECTED")) and
      all(.publishedItemRevisionStatus.distributionChannels[]?; (.crxVersion | parts) < ($v | parts))
    ' <<<"$current" >/dev/null || {
      echo 'A submission is active or this version is not newer than the published version.' >&2
      exit 1
    }
    uploaded=$(request -H 'Content-Type: application/octet-stream' --data-binary "@duet-$VERSION.zip" "$base/upload/$path:upload")
    jq -e --arg item "$item" --arg v "$VERSION" '.itemId == $item and (.crxVersion // $v) == $v' <<<"$uploaded" >/dev/null
    state=$(jq -r .uploadState <<<"$uploaded")
    for ((i=0; i<24; i++)); do
      [[ $state == IN_PROGRESS ]] || break
      sleep 5
      state=$(status | jq -r .lastAsyncUploadState)
    done
    [[ $state == SUCCEEDED ]] || { echo "Upload not confirmed: $state" >&2; exit 1; }
    echo "Upload confirmed for $VERSION. Submitting for review." >&2
    if [[ $MODE == stage-for-review ]]; then publish=STAGED_PUBLISH; fi
    ;;
  *) exit 1 ;;
esac

request --json "{\"publishType\":\"$publish\",\"blockOnWarnings\":true}" "$base/$path:publish" |
  jq -e --arg item "$item" 'select(.itemId == $item and (.state | IN("PENDING_REVIEW", "STAGED", "PUBLISHED", "PUBLISHED_TO_TESTERS"))) | {itemId,state}' |
  tee -a "$GITHUB_STEP_SUMMARY"
