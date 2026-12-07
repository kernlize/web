Feature: Files an applet asks the person for
  The `fs` domain (NAP-FS) lets an applet ask the person to pick a file, files,
  a folder or a place to save (D-090). What they pick from their device shows
  up for that applet under `/picked`, for the session, and is read or written
  in place. That needs nothing but a browser. Shared files are an extra the
  person can switch on in Settings where the browser can keep them: one root,
  `/files`, that every applet with the domain sees, and that a picker can
  answer from as well. A picker hands back paths in one of the two roots,
  never anything about the device.

  Background:
    Given a kernl host over empty storage
    And a fake applesauce pool serving a signed manifest for "chat" requiring "relay"

  Scenario: the domain is offered without shared files
    Given a kernl shell over that host and pool whose files live in memory
    Then the shell offers "fs"
    And the shell says shared files are off

  Scenario: the person's grant is what puts the files in an applet's environment
    Given a kernl shell over that host and pool whose files live in memory
    When the shell resolves the manifest address
    And the shell plans the summary
    Then the plan environment does not offer "fs"
    When the shell allows "fs" for the resolved applet
    And the shell plans the summary
    Then the plan environment offers "fs"

  Scenario: the person picks a file from their device and the applet reads it in place
    Given a kernl shell whose files live in memory, where the person picks "report.md" from their device
    And a mounted applet granted "fs" that has said hello
    When the applet asks for the files' roots
    Then the applet is told of the roots "/picked"
    When the applet asks the person to pick a file
    Then the person was asked to "Choose a file"
    And the applet was handed "/picked/report.md"
    When the applet reads "/picked/report.md"
    Then the applet reads back "# Report"

  Scenario: a file the person picked to open is not the applet's to change
    Given a kernl shell whose files live in memory, where the person picks "report.md" from their device
    And a mounted applet granted "fs" that has said hello
    When the applet asks the person to pick a file
    And the applet writes "mine now" to "/picked/report.md"
    Then the applet's write is refused with "permission-denied"

  Scenario: the person picks where to save and the applet writes there
    Given a kernl shell whose files live in memory, where the person saves to "export.csv" on their device
    And a mounted applet granted "fs" that has said hello
    When the applet asks the person where to save
    Then the person was asked to "Save a file"
    And the applet was handed "/picked/export.csv" to save to
    When the applet writes "a,b" to "/picked/export.csv"
    Then the applet's write committed 3 bytes
    And the person's device holds "a,b" in "export.csv"

  Scenario: a picker the person cancels tells the applet so
    Given a kernl shell whose files live in memory, where the person cancels every picker
    And a mounted applet granted "fs" that has said hello
    When the applet asks the person to pick a file
    Then the applet's picker is refused with "cancelled"

  Scenario: a host that draws no picker cancels every picker
    Given a kernl shell over that host and pool whose files live in memory
    And a mounted applet granted "fs" that has said hello
    When the applet asks the person to pick a file
    Then the applet's picker is refused with "cancelled"

  Scenario: without shared files there is no shared root
    Given a kernl shell over that host and pool whose files live in memory
    And a mounted applet granted "fs" that has said hello
    When the applet reads "/files/note.txt"
    Then the applet's read is refused with "not-found"

  Scenario: a browser that cannot keep shared files still has pickers
    Given the person switched shared files on
    And a kernl shell in a browser that cannot keep shared files, where the person picks "report.md" from their device
    And a mounted applet granted "fs" that has said hello
    Then the shell says this browser cannot keep shared files
    When the applet asks for the files' roots
    Then the applet is told of the roots "/picked"
    When the applet asks the person to pick a file
    Then the applet was handed "/picked/report.md"

  Scenario: with shared files on, an applet saves a file and reads it back
    Given the person switched shared files on
    And a kernl shell over that host and pool whose files live in memory
    And a mounted applet granted "fs" that has said hello
    When the applet asks for the files' roots
    Then the applet is told of the roots "/picked, /files"
    When the applet writes "hello" to "/files/note.txt"
    Then the applet's write committed 5 bytes
    When the applet reads "/files/note.txt"
    Then the applet reads back "hello"
    And the applet's listing of "/files" names "note.txt"

  Scenario: shared files switched on while an applet runs are there at once
    Given a kernl shell over that host and pool whose files live in memory
    And a mounted applet granted "fs" that has said hello
    When the person switches shared files on
    And the applet writes "now" to "/files/now.txt"
    Then the applet's write committed 3 bytes

  Scenario: what one applet saved, the shell sees in the same shared files
    Given the person switched shared files on
    And a kernl shell over that host and pool whose files live in memory
    And a mounted applet granted "fs" that has said hello
    When the applet writes "shared" to "/files/shared.txt"
    Then the shell's own listing of "/files" names "shared.txt"

  Scenario: a watching applet hears about a change
    Given the person switched shared files on
    And a kernl shell over that host and pool whose files live in memory
    And a mounted applet granted "fs" that has said hello
    When the applet watches "/files"
    And the applet writes "x" to "/files/new.txt"
    Then the applet hears that "/files/new.txt" was created

  Scenario Outline: a path outside the roots is refused before anything is touched
    Given the person switched shared files on
    And a kernl shell over that host and pool whose files live in memory
    And a mounted applet granted "fs" that has said hello
    When the applet reads "<path>"
    Then the applet's read is refused with "<reason>"

    Examples:
      | path                 | reason       |
      | /files/../etc/passwd | invalid-path |
      | /etc/passwd          | not-found    |
      | /files-private/a     | not-found    |
      | /picked/not-mine.txt | not-found    |

  Scenario: switching shared files off hides them from an applet that is already running
    Given the person switched shared files on
    And a kernl shell over that host and pool whose files live in memory
    And a mounted applet granted "fs" that has said hello
    When the person switches shared files off
    And the applet reads "/files/note.txt"
    Then the applet's read is refused with "not-found"

  Scenario: with shared files on, the person can pick from them instead
    Given the person switched shared files on
    And a kernl shell whose files live in memory, where the person picks "/files/report.md"
    And the shell's files hold "/files/report.md"
    And a mounted applet granted "fs" that has said hello
    When the applet asks the person to pick a file
    Then the person was asked to "Choose a file"
    And the applet was handed "/files/report.md"

  Scenario: a host that names no files module never offers files
    Given the shell loads no modules
    And a kernl shell over that host and pool whose files live in memory
    Then the shell does not offer "fs"
