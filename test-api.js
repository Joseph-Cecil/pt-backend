const fetch = require('node-fetch');

async function testAPI() {
  try {
    console.log('Testing areas endpoint...');
    const response = await fetch('http://localhost:4000/api/restaurant/areas');
    const data = await response.json();
    console.log('Areas response:', data);
    
    if (data.length > 0) {
      console.log('Testing shops by area...');
      const shopsResponse = await fetch(`http://localhost:4000/api/restaurant/areas/${data[0]}/shops`);
      const shopsData = await shopsResponse.json();
      console.log('Shops response:', shopsData);
    }
  } catch (error) {
    console.error('Error testing API:', error);
  }
}

testAPI();
