![Validation](./validation.png)

## Decision

Reject malformed requests before enqueueing. See the [protocol guide](https://example.org/protocol).

- Validate the request
  - Check the body
  - Check the size
- Queue the accepted request

```ts
if (!valid(request)) return reject(422);
```

| Check | Result |
| --- | --- |
| Invalid body | 422 |
| Valid body | Queued |
