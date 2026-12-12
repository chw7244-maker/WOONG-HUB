import Hub from '@/components/hub';
const titles: Record<string, string> = {
  news:'뉴스', audio:'오디오', music:'음악', calendar:'일정', library:'기록', work:'업무',
  settings:'설정', hobbies:'취미', watch:'작품', football:'축구', wishlist:'관심 상품'
};
export function generateStaticParams() { return Object.keys(titles).map(section => ({section})); }
export async function generateMetadata({params}: {params: Promise<{section:string}>}) {
  return {title: titles[(await params).section] + ' | WOONG HUB'};
}
export default async function Page({ params }: {params: Promise<{section: string}>}) { const {section} = await params; return <Hub section={section}/>; }
