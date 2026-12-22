import { useQuery } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FileQuestion } from "lucide-react";
import type { CustomPage } from "@shared/schema";
import { EmptyState, PageLoading } from "@/components/ui-state";

function parseMarkdown(content: string): string {
  let html = content
    .replace(/^### (.*$)/gim, '<h3 class="text-lg font-semibold mt-4 mb-2">$1</h3>')
    .replace(/^## (.*$)/gim, '<h2 class="text-xl font-semibold mt-6 mb-3">$1</h2>')
    .replace(/^# (.*$)/gim, '<h1 class="text-2xl font-bold mt-6 mb-4">$1</h1>')
    .replace(/\*\*(.*?)\*\*/gim, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/gim, '<em>$1</em>')
    .replace(/^\s*-\s+(.*)$/gim, '<li class="ml-4">$1</li>')
    .replace(/^\s*\d+\.\s+(.*)$/gim, '<li class="ml-4 list-decimal">$1</li>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/gim, '<a href="$2" class="text-primary hover:underline" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/`([^`]+)`/gim, '<code class="bg-muted px-1 py-0.5 rounded text-sm">$1</code>')
    .replace(/\n\n/gim, '</p><p class="mb-4">')
    .replace(/\n/gim, '<br/>');

  html = '<p class="mb-4">' + html + '</p>';

  html = html.replace(/<li/g, '</ul><li').replace(/<\/li>/g, '</li><ul class="list-disc mb-4">');
  html = html.replace(/<\/ul><li/g, '<li').replace(/<\/li><ul class="list-disc mb-4">([^<]*)<li/g, '</li><li$1');

  return html;
}

export default function CustomPageView() {
  const [, params] = useRoute("/page/:slug");
  const slug = params?.slug;

  const { data: page, isLoading, error } = useQuery<CustomPage>({
    queryKey: ["/api/custom-pages/slug", slug],
    queryFn: async () => {
      const response = await fetch(`/api/custom-pages/slug/${slug}`, { credentials: "include" });
      if (!response.ok) {
        if (response.status === 404) {
          throw new Error("Page not found");
        }
        throw new Error("Failed to fetch page");
      }
      return response.json();
    },
    enabled: !!slug,
  });

  if (isLoading) {
    return <PageLoading message="Loading page..." />;
  }

  if (error || !page) {
    return (
      <div className="p-6">
        <EmptyState
          title="Page not found"
          description="The page you're looking for does not exist, or it may have been removed."
          icon={<FileQuestion className="h-7 w-7" />}
        />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6">
      <Card>
        <CardHeader>
          <CardTitle data-testid="text-page-title">{page.title}</CardTitle>
        </CardHeader>
        <CardContent>
          <div
            className="prose prose-sm dark:prose-invert max-w-none"
            dangerouslySetInnerHTML={{ __html: parseMarkdown(page.content) }}
            data-testid="page-content"
          />
        </CardContent>
      </Card>
    </div>
  );
}
