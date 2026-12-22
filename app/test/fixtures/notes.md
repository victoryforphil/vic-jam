Validation
==========

Reject a malformed request **before** it reaches the queue. See [the _intake_ RFC](https://example.org/rfc/7 "Intake") and <https://example.org/status>.

* Schema
    1. Required fields
    2. Unknown fields \*rejected\*
* Limits
  - [x] 1 MiB body
  - [ ] Per-owner rate

~~~ts title="check.ts"
if (body.length > 1024 * 1024) {
	return reject(413);
}
~~~

| Case | Result | Note |
| :--- | -----: | --- |
| `a \| b` | 400 | pipes \| escaped |
| Empty | **422** | [guide][g] |

> **Note**
> Retries keep the same key.  
> Hard break above.

![Flow](./validation.png)

<details><summary>Rejected options</summary>

Queue first, validate later.

</details>

- - -

[g]: https://example.org/guide
