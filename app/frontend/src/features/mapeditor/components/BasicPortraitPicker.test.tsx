import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { BasicPortraitPicker } from "./BasicPortraitPicker";

it("prevents form submission from Enter in the portrait search only", () => {
  const client = new QueryClient();
  client.setQueryData(["basic-portraits"], {});
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<QueryClientProvider client={client}><BasicPortraitPicker onChange={() => {}} /></QueryClientProvider>);
  });
  const search = tree.root.findByProps({ type: "search" });
  const preventDefault = vi.fn();
  search.props.onKeyDown({ key: "Enter", preventDefault });
  search.props.onKeyDown({ key: "Escape", preventDefault });
  expect(preventDefault).toHaveBeenCalledOnce();
  act(() => tree.unmount());
  client.clear();
});
