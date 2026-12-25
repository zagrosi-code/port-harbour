# vhs script for portharbour demo.
# Run: vhs docs/demo.tape
# Produces: docs/demo.gif

Output docs/demo.gif

Set Shell "bash"
Set FontSize 14
Set Width 1280
Set Height 760
Set Padding 12
Set Theme "Synthwave 84"
Set TypingSpeed 60ms
Set PlaybackSpeed 1.0

Hide
Type "./rust/target/release/portharbour --interval 600" Enter
Sleep 1500ms
Show

Sleep 3500ms

# go down the list, the details follow
Type "j" Sleep 900ms
Type "j" Sleep 900ms
Type "j" Sleep 1500ms

# fold the project and unfold it again
Type " " Sleep 1500ms
Type " " Sleep 1200ms

# cycle sort key, then reverse
Type "s" Sleep 1200ms
Type "S" Sleep 1200ms

# filter to something common, then clear
Type "/"
Sleep 400ms
Type "node" Sleep 2000ms
Escape Sleep 1000ms

# only what others can reach, then everything again
Type "e" Sleep 2500ms
Type "e" Sleep 1500ms

# crank refresh rate
Type "+" Sleep 600ms
Type "+" Sleep 600ms
Type "+" Sleep 1500ms

# show help, dismiss
Type "?" Sleep 2500ms
Escape Sleep 500ms

# quit
Type "q"
