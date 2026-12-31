// Find your match: everyone taps these, and two people who are matched see what they have in common.
// Only harmless things: nothing about age, relationships, looks, health, religion, politics or money.
// Each option is what the button says, and how it reads when both people chose it.
export const tastes = [
  { id: 'pets', topic: 'Home', prompt: 'Dogs or cats?', options: [['Dogs', 'Dog people'], ['Cats', 'Cat people'], ['Both', 'Love dogs and cats']] },
  { id: 'trip', topic: 'Travel', prompt: 'Beach or mountains?', options: [['Beach', 'Beach people'], ['Mountains', 'Mountain people']] },
  { id: 'clock', topic: 'Day', prompt: 'Early bird or night owl?', options: [['Early bird', 'Early birds'], ['Night owl', 'Night owls']] },
  { id: 'bbq', topic: 'Food', prompt: 'Which North Carolina barbecue?', options: [['Eastern', 'Team Eastern barbecue'], ['Lexington', 'Team Lexington barbecue'], ['I like both', 'Like both kinds of barbecue']] },
  { id: 'born-nc', topic: 'Places', prompt: 'Were you born in North Carolina?', options: [['Yes', 'Born in North Carolina'], ['No', 'Born outside North Carolina']] },
  { id: 'morning', topic: 'Day', prompt: 'What do you drink in the morning?', options: [['Coffee', 'Start the day with coffee'], ['Tea', 'Start the day with tea'], ['Soda', 'Start the day with soda'], ['Water or juice', 'Start the day with water or juice']] },
  { id: 'pineapple', topic: 'Food', prompt: 'Pineapple on pizza?', options: [['Yes', 'Pineapple on pizza: yes'], ['No', 'Pineapple on pizza: no']] },
  { id: 'season', topic: 'Outside', prompt: 'Which season do you like most?', options: [['Spring', 'Spring fans'], ['Summer', 'Summer fans'], ['Fall', 'Fall fans'], ['Winter', 'Winter fans']] },
  { id: 'radio', topic: 'Music', prompt: 'You pick the music in the car. What is it?', options: [['Country', 'Country in the car'], ['Rock', 'Rock in the car'], ['Hip-hop or R&B', 'Hip-hop or R&B in the car'], ['Pop', 'Pop in the car']] },
  { id: 'instrument', topic: 'Music', prompt: 'Have you ever played an instrument?', options: [['Yes, I still do', 'Play an instrument'], ['I used to', 'Used to play an instrument'], ['Never', 'Never played an instrument']] },
  { id: 'movie', topic: 'Screen', prompt: 'What kind of movie do you put on?', options: [['Comedy', 'Comedy fans'], ['Action', 'Action movie fans'], ['Scary', 'Scary movie fans'], ['Documentary', 'Documentary fans']] },
  { id: 'snack', topic: 'Food', prompt: 'Sweet or salty snacks?', options: [['Sweet', 'Sweet snacks'], ['Salty', 'Salty snacks']] },
  { id: 'seat', topic: 'Travel', prompt: 'Window or aisle seat?', options: [['Window', 'Window seat'], ['Aisle', 'Aisle seat']] },
  { id: 'karaoke', topic: 'Music', prompt: 'Would you sing karaoke?', options: [['Yes, alone', 'Would sing karaoke alone'], ['Only in a group', 'Karaoke, but only in a group'], ['No way', 'No karaoke, thanks']] },
  { id: 'hand', topic: 'Facts', prompt: 'Which hand do you write with?', options: [['Left', 'Left-handed'], ['Right', 'Right-handed']] },
  { id: 'team', topic: 'Places', prompt: 'Who do you cheer for?', options: [['UNC', 'Cheer for UNC'], ['Duke', 'Cheer for Duke'], ['NC State', 'Cheer for NC State'], ['Someone else', "Don't cheer for UNC, Duke or NC State"]] },
  { id: 'tv', topic: 'Facts', prompt: 'Have you ever been on TV?', options: [['Yes', 'Been on TV'], ['No', 'Never been on TV']] },
  { id: 'game', topic: 'Screen', prompt: 'Game night. What do you play?', options: [['Cards', 'Card players'], ['Board games', 'Board game players'], ['Video games', 'Video game players'], ['Charades', 'Charades players']] },
];
