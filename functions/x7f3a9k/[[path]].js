export async function onRequest(context) {
  const { request, params } = context;
  const url = new URL(request.url);
  let rest = (params.path || []).join('/');
  if (rest.startsWith('api/v2/')) rest = 'api/v1/' + rest.slice(7);
  else if (!rest.startsWith('api/v1/')) rest = 'api/v1/' + rest;
  const target = 'https://api-xiao.top/' + rest + url.search;
  return fetch(new Request(target, request));
}
