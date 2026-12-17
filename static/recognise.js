"use strict";
// Keep weights in memory for this set of profiles only. No names are sent
// here, and test queries cannot reach training or model selection.
importScripts("hybrid.js", "identifier.js");
let fitted;
self.onmessage = ({ data }) => {
  try {
    if (data.groups) {
      fitted = Identifier.train(data.groups);
      self.postMessage({ report: fitted.report });
    } else {
      self.postMessage(fitted.compare(data.queries));
    }
  } catch {
    self.postMessage({ reason: "error" });
  }
};
