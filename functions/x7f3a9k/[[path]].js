export async function onRequest(context) {
  const { request, params } = context;
  const url = new URL(request.url);
  const rest = (params.path || []).join('/');
  const target = 'https://api-xiao.top/' + rest + url.search;
  return fetch(new Request(target, request));
}
