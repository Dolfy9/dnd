import { act, create } from "react-test-renderer";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import CatalogView from "./CatalogView";
import SpeciesGallery, { SpeciesImage } from "./SpeciesGallery";

const speciesCard = (images: string[]) => <MemoryRouter><CatalogView storageKey="katalog:druhy" items={["Elf"]}
  columns={[{ label: "Druh", value: name => name }]}
  describe={name => ({ id: name, title: name, href: "/p/Elf", images })} /></MemoryRouter>;

describe("species imagery", () => {
  it("cycles card images without navigation, uses thumbnails and wraps", () => {
    let tree: ReturnType<typeof create>;
    act(() => { tree = create(speciesCard(["0.thumb.webp", "1.thumb.webp"])); });
    expect(tree!.root.findByType("img").props.src).toBe("0.thumb.webp");
    const next = () => tree!.root.findAllByType("button").find(b => b.props["aria-label"] === "Další obrázek: Elf")!;
    const article = tree!.root.findByType("article");
    expect(article.findAllByType("button")).toHaveLength(2);
    act(() => next().props.onClick());
    expect(tree!.root.findByType("img").props.src).toBe("1.thumb.webp");
    act(() => next().props.onClick());
    expect(tree!.root.findByType("img").props.src).toBe("0.thumb.webp");
    act(() => article.props.onKeyDown({ key: "ArrowLeft", preventDefault() {} }));
    expect(tree!.root.findByType("img").props.src).toBe("1.thumb.webp");
    expect(tree!.root.findByType("a").props.href).toBe("/p/Elf");
    expect(tree!.root.findByType("a").findAllByType("button")).toHaveLength(0);
    act(() => tree!.unmount());
  });

  it("shows missing and failed images safely and recovers for a new URL", () => {
    let tree: ReturnType<typeof create>;
    act(() => { tree = create(<SpeciesImage name="Elf" />); });
    expect(tree!.root.findByType("span").props.role).toBe("img");
    act(() => tree!.update(<SpeciesImage name="Elf" src="bad.webp" />));
    act(() => tree!.root.findByType("img").props.onError());
    expect(tree!.root.findAllByType("img")).toHaveLength(0);
    act(() => tree!.update(<SpeciesImage name="Elf" src="good.webp" />));
    expect(tree!.root.findByType("img").props.loading).toBe("lazy");
    act(() => tree!.unmount());
  });

  it("opens a modal with full-size art, keyboard navigation, and Escape dismissal", () => {
    let tree: ReturnType<typeof create>;
    const node = { open: false, showModal: vi.fn(() => { node.open = true; }), close: vi.fn(() => { node.open = false; }) };
    act(() => { tree = create(<SpeciesGallery name="Elf" obrazky={["0.webp", "1.webp"]} nahledy={["0.thumb.webp", "1.thumb.webp"]} />, { createNodeMock: el => el.type === "dialog" ? node : null }); });
    act(() => tree!.root.findAllByType("button")[1].props.onClick());
    expect(node.showModal).toHaveBeenCalledOnce();
    expect(tree!.root.findByType("dialog").findByType("img").props.src).toBe("1.webp");
    act(() => tree!.root.findByType("dialog").props.onKeyDown({ key: "ArrowRight", preventDefault() {} }));
    expect(tree!.root.findByType("dialog").findByType("img").props.src).toBe("0.webp");
    const arrows = tree!.root.findByProps({ className: "image-arrows" });
    expect(arrows.findAllByType("button")).toHaveLength(2);
    act(() => arrows.findAllByType("button")[0].props.onClick());
    expect(tree!.root.findByType("dialog").findByType("img").props.src).toBe("1.webp");
    act(() => tree!.root.findByType("dialog").props.onCancel());
    expect(node.close).toHaveBeenCalledOnce();
    act(() => tree!.unmount());
  });

  it("omits an empty gallery and controls for a single image", () => {
    let tree: ReturnType<typeof create>;
    act(() => { tree = create(<SpeciesGallery name="Elf" />); });
    expect(tree!.toJSON()).toBeNull();
    act(() => tree!.update(speciesCard(["0.webp"])));
    expect(tree!.root.findByType("article").findAllByType("button")).toHaveLength(0);
    act(() => tree!.unmount());
  });
});
