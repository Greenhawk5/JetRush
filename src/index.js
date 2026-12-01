addEventListener('fetch', event => {
    event.respondWith(handleRequest(event.request))
})

async function handleRequest(request) {
    return new Response(
        'Hello from Ali! Jet Rush is running on Arvan Edge!',
        {
            headers: {
                'content-type': 'text/plain; charset=utf-8',
            },
        }
    )
}
