"use client";

import React, { createContext, useContext } from "react";

const EmbeddedBatchContext = createContext("");

export function EmbeddedBatchProvider({
  batchId,
  children,
}: {
  batchId: string;
  children: React.ReactNode;
}) {
  return <EmbeddedBatchContext.Provider value={String(batchId || "").trim()}>{children}</EmbeddedBatchContext.Provider>;
}

export function useEmbeddedBatchId() {
  return useContext(EmbeddedBatchContext);
}
