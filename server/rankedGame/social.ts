export const regions = [
  'Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh','Goa','Gujarat','Haryana',
  'Himachal Pradesh','Jharkhand','Karnataka','Kerala','Madhya Pradesh','Maharashtra','Manipur',
  'Meghalaya','Mizoram','Nagaland','Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana',
  'Tripura','Uttar Pradesh','Uttarakhand','West Bengal','Andaman and Nicobar Islands','Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu','Delhi','Jammu and Kashmir','Ladakh','Lakshadweep','Puducherry',
].sort();

export interface PlayerCard { code: string; name: string }
export interface RoomView {
  code:string; size:number; players:string[]; host:boolean; champion?:string;
  rounds:{a:string; b:string; winner?:string; live:boolean}[][];
  invited?:string; ready?:string; deadline?:number; waiting:boolean; done:boolean;
}
export interface SocialView {
  code:string; region:string; friends:PlayerCard[]; incoming:PlayerCard[]; sent:PlayerCard[];
  invites:{name:string; code:string}[]; room?:RoomView;
}
