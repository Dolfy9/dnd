import { QueryClient } from "@tanstack/react-query";

/** Sdílený QueryClient — main.tsx ho posílá do provideru, pomocné funkce (projectToScreen)
 *  ho používají mimo React strom (akce v tlačítkách mimo hook kontext). */
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});
