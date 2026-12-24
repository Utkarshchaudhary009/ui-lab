import { useEffect, useMemo, useState } from "react";
import { EmbedPreview } from "./lab/embed-preview";
import { Gallery } from "./lab/gallery";
import { PreviewPage } from "./lab/preview-page";
import { getPreview } from "./lab/registry";
import { NotFoundPage } from "./lab/status-pages";
import { useRoute } from "./lab/use-route";

export function App() {
  const route = useRoute();
  const [galleryQuery, setGalleryQuery] = useState("");
  const routeKey =
    route.name === "preview" || route.name === "embed"
      ? `${route.name}:${route.id}`
      : route.name;

  useEffect(() => {
    if (route.name === "preview") {
      const preview = getPreview(route.id);
      document.title = preview
        ? `${preview.title} · UI Lab`
        : "Preview not found · UI Lab";
    } else if (route.name === "embed") {
      document.title = "UI Lab preview";
    } else {
      document.title = "UI Lab";
    }
  }, [route]);

  const page = useMemo(() => {
    if (route.name === "embed") {
      return <EmbedPreview id={route.id} />;
    }
    if (route.name === "preview") {
      return <PreviewPage key={route.id} id={route.id} />;
    }
    if (route.name === "not-found") {
      return <NotFoundPage />;
    }
    return <Gallery query={galleryQuery} onQueryChange={setGalleryQuery} />;
  }, [route, galleryQuery]);

  useEffect(() => {
    if (!routeKey.startsWith("embed:")) {
      window.scrollTo(0, 0);
    }
  }, [routeKey]);

  return page;
}
