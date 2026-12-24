# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

The integration talks to the Duet boards configured by the user, on the local
network, over plain HTTP (or HTTPS when the address says so): the same API as
Duet Web Control. Their passwords stay in the Gladys configuration; the
integration sends them only to the board, in its login request
(`rr_connect`, `/machine/connect`), and never writes them to the logs or to
`/data`. `/data/duet-state.json` holds what each printer has (its name, its
tools, bed and chamber), nothing secret. When the user allows commands, the
integration can pause, resume and cancel a print; it never sends any other
G-code, and no heating command.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
the Duet boards, their firmware and Duet Software Framework.
