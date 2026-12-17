"use strict";
// Short-lived worker. This receives only groups of numeric vectors and one query.
importScripts("hybrid.js", "identifier.js");
self.onmessage = ({ data }) => {
  try {
    self.postMessage(Identifier.predict(data.groups, data.query));
  } catch {
    self.postMessage({ reason: "error" });
  }
};
