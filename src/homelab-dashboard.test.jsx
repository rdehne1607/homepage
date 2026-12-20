// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import Dashboard from "./components/homelab/dashboard";

vi.mock("components/bookmarks/group", () => ({ default: () => null }));
vi.mock("components/widgets/widget", () => ({ default: () => null }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));
vi.mock("swr", () => ({
  default: (url) => ({
    data: {
      name: "Viewer",
      admin: true,
      items: url.includes("manage")
        ? []
        : [
            {
              id: "movies",
              title: "Cinema",
              value: "movies",
              type: "metric",
              href: "https://movies.example.org",
              stats: [
                ["Films", 0],
                ["Series", 1234],
              ],
            },
            { id: "dns", title: "DNS", value: "dns", type: "metric", stats: [] },
          ],
      catalog: [{ id: "movies", title: "Jellyfin" }],
      groups: [],
    },
  }),
}));
it("renders live totals, isolated failures and the administrator source picker", () => {
  render(<Dashboard />);
  expect(screen.getByText("0")).toBeTruthy();
  expect(screen.getByText("1,234")).toBeTruthy();
  expect(screen.getByText("Cinema").closest("a").getAttribute("href")).toBe("https://movies.example.org");
  expect(screen.getByText("Statistics unavailable")).toBeTruthy();
  fireEvent.click(screen.getByText("Manage"));
  fireEvent.click(screen.getByText(/Add widget or bookmark/));
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "metric" } });
  expect(screen.getByText("Jellyfin")).toBeTruthy();
});
