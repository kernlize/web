Feature: Shell services and adapter
  kehto's reference services run over the shell's applesauce layer and the
  host's hooks. Every network path goes through the one pool; links open only
  over https and mailto; resources go through the bridges; notifications and
  links surface through the host.

  Background:
    Given kernl relay tiers over empty storage
    And a fake applesauce pool
    And an event store
    And kernl services with a signing account and a fake bridge registry

  Scenario: the registry covers the domains kernl serves
    Then the service registry has "relay,identity,theme,notify,link,resource,media,outbox"

  Scenario: the theme can be left to a module, and uploads and settings handed in
    Given kernl services that leave the theme to a module and are handed an uploader and settings
    Then the service registry has "relay,identity,notify,link,resource,media,outbox,config,upload"

  Scenario: notifications surface through the host
    When service "notify" handles '{"type":"notify.send","id":"n1","title":"Hello","body":"World"}' from window "w1"
    Then the host was notified "Hello" with body "World" for window "w1"
    When service "notify" handles '{"type":"notify.send","id":"n2","title":"Quiet"}' from window "w1"
    Then the host was notified "Quiet" without a body for window "w1"

  Scenario: links open only over https and mailto
    When service "link" handles '{"type":"link.open","id":"l1","url":"https://example.com/page"}' from window "w1"
    Then the host opened "https://example.com/page"
    And the service replied with a "link.open.result" whose "status" is "opened"
    When service "link" handles '{"type":"link.open","id":"l2","url":"http://example.com/page"}' from window "w1"
    Then the service replied with a "link.open.result" whose "status" is "denied"
    And the host opened 1 links

  Scenario: identity answers from the active signer
    When service "identity" handles '{"type":"identity.getPublicKey","id":"i1"}' from window "w1"
    Then the service replied with a "identity.getPublicKey.result" whose "pubkey" is the signing pubkey

  Scenario: the theme defaults unless the host supplies a valid one
    When service "theme" handles '{"type":"theme.get","id":"t1"}' from window "w1"
    Then the service replied with a "theme.get.result" whose theme primary is "#7aa2f7"
    Given kernl services with the theme '{"colors":{"background":"#000","text":"#fff","primary":"#f0f"}}'
    When service "theme" handles '{"type":"theme.get","id":"t2"}' from window "w1"
    Then the service replied with a "theme.get.result" whose theme primary is "#f0f"
    And the theme '{"colors":{"background":"#000"}}' is not a theme
    And the theme 'null' is not a theme

  Scenario: relay subscriptions run through the shared pool
    Given the fake pool serves 2 events
    When service "relay" handles '{"type":"relay.subscribe","id":"r1","subId":"s1","filters":[{"kinds":[1]}]}' from window "w1"
    Then the service replied with envelope types containing "relay.event,relay.eose"
    And the fake pool received a "req" for the "general" tier

  Scenario: resources resolve through the bridges in the applet's name
    When service "resource" handles '{"type":"resource.bytes","id":"b1","url":"https://files.example/a.txt"}' from window "w1"
    Then the fake bridges resolved "https://files.example/a.txt" for applet "chat"
    And the service replied with a "resource.bytes.result"
    And the resource init for window "ghost" names "shell" as requester
    And the resource init keeps headers when the service passes them

  Scenario: outbox reads and writes use the router over the pool and the active signer
    Given the fake pool serves 1 events
    When service "outbox" handles '{"type":"outbox.query","id":"o1","filters":[{"kinds":[1]}]}' from window "w1"
    Then the service eventually replied with a "outbox.query.result" carrying 1 events
    When service "outbox" handles '{"type":"outbox.publish","id":"o2","event":{"kind":1,"content":"hi","tags":[],"created_at":1700000000}}' from window "w1"
    Then the service eventually replied with a "outbox.publish.result" whose "ok" is true
    And the fake pool received a "publish" for "wss://relay.damus.io,wss://nos.lol,wss://relay.primal.net"
    Given the signing account publishes a relay list writing to "wss://nos.lol"
    When service "outbox" handles '{"type":"outbox.publish","id":"o3","event":{"kind":1,"content":"hi","tags":[],"created_at":1700000000}}' from window "w1"
    Then the service eventually replied with a "outbox.publish.result" whose "ok" is true
    And the fake pool received a "publish" for "wss://nos.lol/"
    Given kernl services without a signer
    When service "outbox" handles '{"type":"outbox.publish","id":"o4","event":{"kind":1,"content":"hi","tags":[],"created_at":1700000000}}' from window "w1"
    Then the service eventually replied with a "outbox.publish.result" whose "ok" is false

  Scenario: an outbox publish that one write relay refuses still succeeds
    Given the signing account publishes a relay list writing to "wss://nos.lol,wss://relay.damus.io"
    And the fake pool relays "wss://relay.damus.io/" answer publishes with a refusal
    When service "outbox" handles '{"type":"outbox.publish","id":"p1","event":{"kind":1,"content":"hi","tags":[],"created_at":1700000000}}' from window "w1"
    Then the service eventually replied with a "outbox.publish.result" whose "ok" is true
    Given the fake pool relays "wss://nos.lol/" answer publishes with a refusal
    When service "outbox" handles '{"type":"outbox.publish","id":"p2","event":{"kind":1,"content":"hi","tags":[],"created_at":1700000000}}' from window "w1"
    Then the service eventually replied with a "outbox.publish.result" whose "ok" is false

  Scenario: the shell adapter decides what kehto left open
    Given a kernl shell adapter
    Then the adapter creates no windows, has no worker relay, drops a forwarded key nobody takes and shows update banners
    And the adapter verifies a signed event and rejects a forged one
    And the adapter advertises the link domain and its services
    And the adapter keeps a restrictive ACL, hands the runtime the firewall and its rate limiter, and asks the shell about focus and every port message
    When the adapter adds "wss://relay.mine" to tier "outbox" and "wss://ignored" to tier "nonsense"
    Then the adapter relay config has outbox "wss://relay.mine"
    When the adapter removes "wss://relay.mine" from tier "outbox" and "wss://ignored" from tier "nonsense"
    Then the adapter relay config has outbox ""
    And the adapter has no network suggestions
    And the adapter forwards unrouted messages when asked to

  Scenario: the default messaging registry describes what it cannot do yet
    Given the default messaging registry over empty storage
    Then provider "private" is unavailable because "sign-in-required"
    And provider "legacy" is unavailable because "sign-in-required"
    And provider "ratchet" is unavailable because "no-runtime"
    And creating the "private" backend throws "unavailable:sign-in-required"

  Scenario: a supplied runtime makes the ratchet provider available
    Given the default messaging registry over empty storage with a "ratchet" backend
    Then provider "ratchet" is available

  Scenario: a supplied backend makes a provider available and preferences persist
    Given the default messaging registry over empty storage with a "private" backend
    Then provider "private" is available
    When provider "private" is enabled
    Then storage key "kernl:messaging:v1" lists "private" as enabled
    When the default messaging registry is created again over the same storage with a "private" backend
    Then provider "private" reports enabled

  Scenario: the default bridges are the web bridge plus four honest placeholders
    Given the default bridge registry
    Then the bridges are "http,blossom,torrent,nzb,soulseek,mail"
    And bridge for scheme "magnet" is unavailable because "no-backend"
    And bridge for scheme "https" is available

  Scenario: a torrent backend wins over the hand-off for magnet links only
    Given the default bridge registry with a hand-off opener and a torrent backend
    Then bridge for scheme "magnet" is available
    And bridge for scheme "nzb" hands off to the device
    When the default bridges resolve "magnet:?xt=urn:btih:ABCDEF0123456789ABCDEF0123456789ABCDEF01"
    Then the torrent backend was asked for "abcdef0123456789abcdef0123456789abcdef01"
    And the hand-off opener was never called

  Scenario Outline: with a hand-off opener the default bridges open an app on the device
    Given the default bridge registry with a hand-off opener
    Then bridge for scheme "<scheme>" hands off to the device
    And bridge for scheme "https" is available
    When the default bridges resolve "<uri>"
    Then the hand-off opener was called once with "<opened>"

    Examples:
      | scheme | uri                                                                     | opened                                                                  |
      | magnet | magnet:?xt=urn:btih:ABCDEF0123456789ABCDEF0123456789ABCDEF01&dn=Mix     | magnet:?xt=urn:btih:abcdef0123456789abcdef0123456789abcdef01&dn=Mix     |
      | nzb    | https://indexer.example/get/1.nzb                                       | https://indexer.example/get/1.nzb                                       |
      | slsk   | slsk://ada/Music/01.flac                                                | slsk://ada/Music/01.flac                                                |
      | mailto | mailto:ada@example.com?subject=Hi                                       | mailto:ada@example.com?subject=Hi                                       |

  Scenario: A named applet address is put to the person, never opened as a web link
    Given kernl services with an internal applet link review
    And the exact link passes the firewall
    When window "w1" opens a link to a kind 35129 address
    Then the shell asked to open an applet link from "w1" naming "Toy Rocket"
    And the review names the applet "routstr-stats" at the relays "wss://relay.damus.io, wss://nos.lol"
    And the firewall was asked about the link 1 times
    When the person allows the applet link
    Then the service replied with a "link.open.result" whose "status" is "opened"
    And the host opened 0 links

  Scenario: Refusing the review opens nothing
    Given kernl services with an internal applet link review
    When window "w1" opens a link to a kind 35129 address
    Then the shell asked to open an applet link from "w1" naming "Toy Rocket"
    When the person refuses the applet link
    Then the service replied with a "link.open.result" whose "status" is "denied"
    And the host opened 0 links

  Scenario: A named applet address needs no relay hints
    Given kernl services with an internal applet link review
    When window "w1" opens an applet-shaped link with "no relay hints"
    Then the shell asked to open an applet link from "w1" naming "Toy Rocket"
    And the review names the applet "test" at the relays ""
    When the person allows the applet link
    Then the service replied with a "link.open.result" whose "status" is "opened"
    And the host opened 0 links

  Scenario: The relays a link names are cut to the secure, public ones the shell may dial
    Given kernl services with an internal applet link review
    When window "w1" opens an applet-shaped link with "unusable relay hints"
    Then the review names the applet "test" at the relays "wss://nos.lol"

  Scenario: An all-caps address names the same applet
    Given kernl services with an internal applet link review
    When window "w1" opens an applet-shaped link with "all caps"
    Then the review names the applet "routstr-stats" at the relays "wss://relay.damus.io, wss://nos.lol"
    When the person allows the applet link
    Then the service replied with a "link.open.result" whose "status" is "opened"

  Scenario Outline: Other applet-shaped links are refused before the firewall asks
    Given kernl services with an internal applet link review
    And the exact link passes the firewall
    When window "w1" opens an applet-shaped link with "<defect>"
    Then the service replied with a "link.open.result" whose "status" is "denied"
    And the service replied with a "link.open.result" whose "error" is "unsupported-scheme"
    And no applet link was put to the person
    And the firewall was asked about the link 0 times
    And the host opened 0 links

    Examples:
      | defect        |
      | wrong kind    |
      | malformed     |
      | query suffix  |
      | fragment      |
      | authority     |
      | mixed case    |
      | space         |

  Scenario Outline: A message kehto does not answer gets no reply from the shell
    Given kernl services with an internal applet link review
    When service "link" handles '<message>' from window "w1"
    Then <outcome>

    Examples:
      | message                                            | outcome                                                                  |
      | {"type":"link.open","url":"nostr:naddr1qq"}         | the service sent no reply                                                |
      | {"type":"link.open","id":"","url":"nostr:naddr1qq"} | the service sent no reply                                                |
      | {"type":"link.open","id":"x"}                       | the service replied with a "link.open.result" whose "status" is "denied" |
      | {"type":"notify.send","id":"x"}                     | the service sent no reply                                                |

  Scenario: A link from a window the shell cannot name is refused
    Given kernl services with an internal applet link review
    When window "w2" opens a link to a kind 35129 address
    Then the service replied with a "link.open.result" whose "status" is "denied"
    And no applet link was put to the person
    And the host opened 0 links

  Scenario: Without a review to draw, an applet link is refused
    Given kernl services without an applet link review
    When window "w1" opens a link to a kind 35129 address
    Then the service replied with a "link.open.result" whose "status" is "denied"
    And the host opened 0 links
