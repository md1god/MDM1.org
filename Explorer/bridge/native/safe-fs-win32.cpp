// safe-fs-win32.cpp — secure per-request filesystem helper for Explorer's restricted bridge.
// Every parent component is opened relative to an already-held directory HANDLE.
// Reparse points (symlink/junction/reparse) are rejected. Final operations are relative
// to the locked parent directory; atomic write uses temp + handle-relative rename.
#ifndef _WIN32
int main() { return 2; }
#else

#include <windows.h>
#include <winternl.h>
#include <iostream>
#include <iterator>
#include <string>
#include <vector>
#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>

#ifndef OBJ_DONT_REPARSE
#define OBJ_DONT_REPARSE 0x00001000L
#endif
#ifndef FILE_OPEN_FOR_BACKUP_INTENT
#define FILE_OPEN_FOR_BACKUP_INTENT 0x00004000L
#endif
#ifndef FILE_SYNCHRONOUS_IO_NONALERT
#define FILE_SYNCHRONOUS_IO_NONALERT 0x00000020L
#endif
#ifndef FILE_NON_DIRECTORY_FILE
#define FILE_NON_DIRECTORY_FILE 0x00000040L
#endif
#ifndef FILE_DIRECTORY_FILE
#define FILE_DIRECTORY_FILE 0x00000001L
#endif
#ifndef FILE_OPEN_REPARSE_POINT
#define FILE_OPEN_REPARSE_POINT 0x00200000L
#endif
#define FILE_OPEN_X 1
#define FILE_CREATE_X 2
#define FILE_OPEN_IF_X 3

extern "C" NTSTATUS NTAPI NtCreateFile(PHANDLE, ACCESS_MASK, POBJECT_ATTRIBUTES, PIO_STATUS_BLOCK, PLARGE_INTEGER, ULONG, ULONG, ULONG, ULONG, PVOID, ULONG);
extern "C" NTSTATUS NTAPI NtClose(HANDLE);
extern "C" NTSTATUS NTAPI NtReadFile(HANDLE, HANDLE, PIO_APC_ROUTINE, PVOID, PIO_STATUS_BLOCK, PVOID, ULONG, PLARGE_INTEGER, PULONG);
extern "C" NTSTATUS NTAPI NtWriteFile(HANDLE, HANDLE, PIO_APC_ROUTINE, PVOID, PIO_STATUS_BLOCK, PVOID, ULONG, PLARGE_INTEGER, PULONG);
extern "C" NTSTATUS NTAPI NtFlushBuffersFile(HANDLE, PIO_STATUS_BLOCK);
extern "C" NTSTATUS NTAPI NtQueryInformationFile(HANDLE, PIO_STATUS_BLOCK, PVOID, ULONG, FILE_INFORMATION_CLASS);
extern "C" NTSTATUS NTAPI NtSetInformationFile(HANDLE, PIO_STATUS_BLOCK, PVOID, ULONG, FILE_INFORMATION_CLASS);
extern "C" NTSTATUS NTAPI NtDeleteFile(POBJECT_ATTRIBUTES);

static const NTSTATUS ST_NO_MORE_FILES = (NTSTATUS)0x80000006L;
static const NTSTATUS ST_NAME_NOT_FOUND = (NTSTATUS)0xC0000034L;
static const NTSTATUS ST_PATH_NOT_FOUND = (NTSTATUS)0xC000003AL;
static const NTSTATUS ST_NAME_COLLISION = (NTSTATUS)0xC0000035L;
static const NTSTATUS ST_REPARSE_ENCOUNTERED = (NTSTATUS)0xC000050BL;
static const NTSTATUS ST_REPARSE_NOT_RESOLVED = (NTSTATUS)0xC000050CL;
static const NTSTATUS ST_DIRECTORY_NOT_EMPTY = (NTSTATUS)0xC0000101L;
static const NTSTATUS ST_FILE_IS_DIRECTORY = (NTSTATUS)0xC00000BAL;
static const NTSTATUS ST_NOT_DIRECTORY = (NTSTATUS)0xC0000103L;

static const ULONG ATTR_REPARSE = 0x00000400;
static const ULONG ATTR_DIRECTORY = 0x00000010;
static const ULONG SHARE_RW = FILE_SHARE_READ | FILE_SHARE_WRITE;   // deliberately NOT FILE_SHARE_DELETE

struct FILE_ATTRIBUTE_TAG_INFORMATION_X { ULONG FileAttributes; ULONG ReparseTag; };
struct FILE_STANDARD_INFORMATION_X { LARGE_INTEGER AllocationSize; LARGE_INTEGER EndOfFile; ULONG NumberOfLinks; BOOLEAN DeletePending; BOOLEAN Directory; };
struct FILE_RENAME_INFORMATION_X { BOOLEAN ReplaceIfExists; HANDLE RootDirectory; ULONG FileNameLength; WCHAR FileName[1]; };
struct FILE_DISPOSITION_INFORMATION_X { BOOLEAN DeleteFile; };
struct FILE_END_OF_FILE_INFORMATION_X { LARGE_INTEGER EndOfFile; };
static const FILE_INFORMATION_CLASS CLASS_STANDARD = (FILE_INFORMATION_CLASS)5;
static const FILE_INFORMATION_CLASS CLASS_DISPOSITION = (FILE_INFORMATION_CLASS)13;
static const FILE_INFORMATION_CLASS CLASS_RENAME = (FILE_INFORMATION_CLASS)10;
static const FILE_INFORMATION_CLASS CLASS_ATTRIBUTE_TAG = (FILE_INFORMATION_CLASS)35;

struct Failure { std::string code = "ERROR"; std::string message; };
struct FailureErr : Failure { FailureErr(const Failure& f) { code=f.code; message=f.message; } };
static Failure fail(const std::string& code, const std::string& message) { Failure f; f.code=code; f.message=message; return f; }
static bool ok(NTSTATUS st) { return st >= 0; }
static bool notFound(NTSTATUS st) { return st == ST_NAME_NOT_FOUND || st == ST_PATH_NOT_FOUND; }
static bool reparseStatus(NTSTATUS st) { return st == ST_REPARSE_ENCOUNTERED || st == ST_REPARSE_NOT_RESOLVED || st == (NTSTATUS)0xC0000500L || st == (NTSTATUS)0xC0000501L; }

static Failure ntFail(NTSTATUS st, const std::string& what) {
  if (reparseStatus(st)) return fail("SYMLINK_DENIED", "reparse point forbidden: " + what);
  if (st == ST_NAME_COLLISION) return fail("ALREADY_EXISTS", "already exists: " + what);
  if (st == ST_DIRECTORY_NOT_EMPTY) return fail("DIRECTORY_NOT_EMPTY", what + ": directory not empty");
  if (st == ST_FILE_IS_DIRECTORY || st == ST_NOT_DIRECTORY) return fail("IS_DIR", what + ": directory/file type mismatch");
  char buf[32]; snprintf(buf, sizeof(buf), "0x%lx", (unsigned long)st);
  return fail("ERROR", what + " failed NTSTATUS=" + std::string(buf));
}

struct Scope {
  std::vector<HANDLE> hs;
  ~Scope() { for (int i=(int)hs.size()-1;i>=0;i--) if(hs[i]) NtClose(hs[i]); }
  void add(HANDLE h) { hs.push_back(h); }
};

// ---- JSON (minimal request/response) ----
static bool jsonString(const std::string& in, size_t& p, std::string& out) {
  if(p>=in.size()||in[p]!='"')return false;p++;out.clear();
  while(p<in.size()){char c=in[p++];if(c=='"')return true;if(c=='\\'&&p<in.size()){char e=in[p++];if(e=='n')out+='\n';else if(e=='r')out+='\r';else if(e=='t')out+='\t';else if(e=='b')out+='\b';else if(e=='f')out+='\f';else if(e=='u'){if(p+4>in.size())return false;unsigned code=0;for(int i=0;i<4;i++){char h=in[p++];code<<=4;if(h>='0'&&h<='9')code+=h-'0';else if(h>='a'&&h<='f')code+=10+h-'a';else if(h>='A'&&h<='F')code+=10+h-'A';else return false;}if(code<0x80)out+=(char)code;else if(code<0x800){out+=(char)(0xC0|(code>>6));out+=(char)(0x80|(code&63));}else{out+=(char)(0xE0|(code>>12));out+=(char)(0x80|((code>>6)&63));out+=(char)(0x80|(code&63));}}else out+=e;}else out+=c;}return false;
}
static bool findKey(const std::string& in, const std::string& key, size_t& valPos) {
  size_t p=0;while(p<in.size()){if(in[p]!='"'){p++;continue;}std::string k;size_t after=p;if(!jsonString(in,after,k))return false;p=after;while(p<in.size()&&isspace((unsigned char)in[p]))p++;if(p>=in.size()||in[p]!=':')continue;p++;if(k==key){while(p<in.size()&&isspace((unsigned char)in[p]))p++;valPos=p;return true;}}return false;
}
static bool getString(const std::string& in,const std::string& key,std::string& out){size_t p;if(!findKey(in,key,p))return false;return jsonString(in,p,out);}
static bool getBool(const std::string& in,const std::string& key,bool& out){size_t p;if(!findKey(in,key,p))return false;if(in.compare(p,4,"true")==0){out=true;return true;}if(in.compare(p,5,"false")==0){out=false;return true;}return false;}
static std::string jsonEscape(const std::string& s){std::string out="\"";for(unsigned char c:s){switch(c){case '"':out+="\\\"";break;case '\\':out+="\\\\";break;case '\n':out+="\\n";break;case '\r':out+="\\r";break;case '\t':out+="\\t";break;default:if(c<0x20){char b[8];snprintf(b,8,"\\u%04x",c);out+=b;}else out+=(char)c;}}out+="\"";return out;}

// ---- base64 ----
static const char B64[]="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
static std::string b64enc(const std::vector<unsigned char>& in){std::string out;for(size_t i=0;i<in.size();i+=3){unsigned a=in[i];unsigned b=i+1<in.size()?in[i+1]:0;unsigned c=i+2<in.size()?in[i+2]:0;out+=B64[a>>2];out+=B64[((a&3)<<4)|(b>>4)];out+=i+1<in.size()?B64[((b&15)<<2)|(c>>6)]:'=';out+=i+2<in.size()?B64[c&63]:'=';}return out;}
static int b64val(char c){if(c>='A'&&c<='Z')return c-'A';if(c>='a'&&c<='z')return 26+c-'a';if(c>='0'&&c<='9')return 52+c-'0';if(c=='+')return 62;if(c=='/')return 63;return -1;}
static bool b64dec(const std::string& in,std::vector<unsigned char>& out){size_t i=0;while(i<in.size()){while(i<in.size()&&isspace((unsigned char)in[i]))i++;if(i>=in.size())break;int v[4];for(int j=0;j<4;j++){while(i<in.size()&&isspace((unsigned char)in[i]))i++;if(i>=in.size())return false;char c=in[i++];if(c=='='){v[j]=-2;}else{v[j]=b64val(c);if(v[j]<0)return false;}}if(v[0]<0||v[1]<0)return false;if(v[2]==-2&&v[3]!=-2)return false;out.push_back((unsigned char)((v[0]<<2)|(v[1]>>4)));if(v[2]!=-2){out.push_back((unsigned char)((v[1]<<4)|(v[2]>>2)));if(v[3]!=-2)out.push_back((unsigned char)((v[2]<<6)|v[3]));}}return true;}

// ---- UTF-8 / wide ----
static std::wstring wide(const std::string& s){if(s.empty())return L"";int n=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,s.data(),(int)s.size(),nullptr,0);if(n<=0)return L"";std::wstring w((size_t)n,0);MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,s.data(),(int)s.size(),&w[0],n);return w;}
static std::string utf8(const std::wstring& w){if(w.empty())return "";int n=WideCharToMultiByte(CP_UTF8,0,w.data(),(int)w.size(),nullptr,0,nullptr,nullptr);if(n<=0)return "";std::string s((size_t)n,0);WideCharToMultiByte(CP_UTF8,0,w.data(),(int)w.size(),&s[0],n,nullptr,nullptr);return s;}

static bool validComponent(const std::wstring& c){if(c.empty()||c==L"."||c==L".."||c.size()>255)return false;for(wchar_t ch:c){if(ch==L'\\'||ch==L'/'||ch==L':'||ch==0)return false;}return true;}
static std::vector<std::wstring> splitRel(const std::string& rel){std::vector<std::wstring> out;if(rel.empty())return out;std::wstring w=wide(rel);size_t i=0;while(i<w.size()){size_t j=w.find(L'/',i);if(j==std::wstring::npos)j=w.size();std::wstring seg=w.substr(i,j-i);if(!seg.empty())out.push_back(seg);i=j+1;}return out;}

// ---- secure NT directory-relative opens ----
static bool queryAttrs(HANDLE h,ULONG& attrs,Failure& err,const std::string& what="attribute query"){FILE_ATTRIBUTE_TAG_INFORMATION_X info{};IO_STATUS_BLOCK ios{};NTSTATUS st=NtQueryInformationFile(h,&ios,&info,sizeof(info),CLASS_ATTRIBUTE_TAG);if(!ok(st)){err=ntFail(st,what);return false;}attrs=info.FileAttributes;return true;}

static OBJECT_ATTRIBUTES objAttr(HANDLE root,PUNICODE_STRING name){OBJECT_ATTRIBUTES oa{};oa.Length=sizeof(oa);oa.RootDirectory=root;oa.ObjectName=name;oa.Attributes=OBJ_CASE_INSENSITIVE|OBJ_DONT_REPARSE;return oa;}

static bool openChildDir(HANDLE parent,const std::wstring& name,bool create,HANDLE& out,Failure& err,bool requireWrite);
static HANDLE openRoot(const std::wstring& root,const std::string& op,Scope& scope,Failure& err){
  const bool writeOp = op=="write" || op=="mkdir" || op=="delete" || op=="append";
  // Do not pass an absolute user path to CreateFileW: that follows intermediate
  // junctions. Open the volume root, then walk every component relative to a
  // held handle with OBJ_DONT_REPARSE + FILE_OPEN_REPARSE_POINT.
  std::wstring absolute=root;
  if(absolute.rfind(L"\\\\?\\",0)==0) absolute=absolute.substr(4);
  if(absolute.size()<3 || absolute[1]!=L':' || (absolute[2]!=L'\\' && absolute[2]!=L'/')){
    err=fail("ROOT_UNSUPPORTED","only absolute drive-letter roots are supported by the secure Windows backend");return nullptr;
  }
  std::wstring drive=absolute.substr(0,3);
  HANDLE current=CreateFileW(drive.c_str(),FILE_READ_ATTRIBUTES|FILE_TRAVERSE|SYNCHRONIZE,SHARE_RW,nullptr,OPEN_EXISTING,FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
  if(current==INVALID_HANDLE_VALUE){err=fail("ERROR","cannot open volume root");return nullptr;}
  scope.add(current);
  ULONG attrs=0;if(!queryAttrs(current,attrs,err,"volume root attribute query"))return nullptr;
  if((attrs&ATTR_REPARSE)||!(attrs&ATTR_DIRECTORY)){err=fail("ROOT_UNSUPPORTED","volume root is not a plain directory");return nullptr;}
  size_t i=3;
  while(i<absolute.size()){
    while(i<absolute.size() && (absolute[i]==L'\\' || absolute[i]==L'/')) i++;
    if(i>=absolute.size()) break;
    size_t j=i;while(j<absolute.size() && absolute[j]!=L'\\' && absolute[j]!=L'/') j++;
    std::wstring segment=absolute.substr(i,j-i);
    if(!validComponent(segment)){err=fail("PATH_INVALID","invalid granted-root component");return nullptr;}
    HANDLE next=nullptr;
    if(!openChildDir(current,segment,false,next,err,writeOp && j==absolute.size())) return nullptr;
    scope.add(next);
    current=next;
    i=j;
  }
  return current;
}
static bool openChildDir(HANDLE parent,const std::wstring& name,bool create,HANDLE& out,Failure& err,bool requireWrite){
  out=nullptr;UNICODE_STRING uname;RtlInitUnicodeString(&uname,name.c_str());OBJECT_ATTRIBUTES oa=objAttr(parent,&uname);IO_STATUS_BLOCK ios{};
  ACCESS_MASK access=FILE_READ_ATTRIBUTES|FILE_TRAVERSE|SYNCHRONIZE;
  if(requireWrite) access|=FILE_ADD_FILE|FILE_ADD_SUBDIRECTORY|FILE_DELETE_CHILD|DELETE;
  NTSTATUS st=NtCreateFile(&out,access,&oa,&ios,nullptr,0,SHARE_RW,create?FILE_OPEN_IF_X:FILE_OPEN_X,FILE_DIRECTORY_FILE|FILE_OPEN_FOR_BACKUP_INTENT|FILE_OPEN_REPARSE_POINT|FILE_SYNCHRONOUS_IO_NONALERT,nullptr,0);
  if(!ok(st)){err=ntFail(st,"open directory component "+utf8(name));return false;}
  ULONG attrs=0;if(!queryAttrs(out,attrs,err)){NtClose(out);out=nullptr;return false;}
  if(attrs&ATTR_REPARSE){NtClose(out);out=nullptr;err=fail("SYMLINK_DENIED","reparse component forbidden: "+utf8(name));return false;}
  if(!(attrs&ATTR_DIRECTORY)){NtClose(out);out=nullptr;err=fail("NOT_DIR","non-directory component: "+utf8(name));return false;}return true;
}

static bool openAnyChild(HANDLE parent,const std::wstring& name,bool create,HANDLE& out,Failure& err,bool& missing){
  out=nullptr;missing=false;UNICODE_STRING uname;RtlInitUnicodeString(&uname,name.c_str());OBJECT_ATTRIBUTES oa=objAttr(parent,&uname);IO_STATUS_BLOCK ios{};
  NTSTATUS st=NtCreateFile(&out,FILE_READ_ATTRIBUTES|SYNCHRONIZE|DELETE,&oa,&ios,nullptr,0,SHARE_RW,create?FILE_OPEN_IF_X:FILE_OPEN_X,FILE_OPEN_REPARSE_POINT|FILE_SYNCHRONOUS_IO_NONALERT,nullptr,0);
  if(!ok(st)){if(notFound(st)){missing=true;return false;}err=ntFail(st,"open child "+utf8(name));return false;}return true;
}

static bool holdParent(HANDLE root,const std::vector<std::wstring>& targetSegs,bool createParents,bool requireWrite,Scope& scope,HANDLE& parent,Failure& err){
  if(targetSegs.empty()){err=fail("PATH_INVALID","empty target");return false;}std::vector<std::wstring> dirs=targetSegs;dirs.pop_back();parent=root;
  for(const auto& seg:dirs){if(!validComponent(seg)){err=fail("PATH_INVALID","invalid component");return false;}HANDLE h=nullptr;if(!openChildDir(parent,seg,createParents,h,err,createParents||requireWrite))return false;scope.add(h);parent=h;}return true;
}
static bool holdDir(HANDLE root,const std::vector<std::wstring>& dirs,Scope& scope,HANDLE& dir,Failure& err){dir=root;for(const auto& seg:dirs){if(!validComponent(seg)){err=fail("PATH_INVALID","invalid component");return false;}HANDLE h=nullptr;if(!openChildDir(dir,seg,false,h,err,false))return false;scope.add(h);dir=h;}return true;}

// ---- read / write / rename ----
static bool readHandle(HANDLE h,std::vector<unsigned char>& out,uint64_t maxBytes,Failure& err){
  FILE_STANDARD_INFORMATION_X info{};IO_STATUS_BLOCK ios{};NTSTATUS st=NtQueryInformationFile(h,&ios,&info,sizeof(info),CLASS_STANDARD);if(!ok(st)){err=ntFail(st,"file size query");return false;}if(info.EndOfFile.QuadPart<0){err=fail("ERROR","negative size");return false;}if((uint64_t)info.EndOfFile.QuadPart>maxBytes){err=fail("TOO_LARGE","file too large");return false;}out.resize((size_t)info.EndOfFile.QuadPart);size_t done=0;while(done<out.size()){ULONG chunk=(ULONG)std::min<size_t>(out.size()-done,1024*1024);ULONG got=0;IO_STATUS_BLOCK rs{};st=NtReadFile(h,nullptr,nullptr,nullptr,&rs,out.data()+done,chunk,nullptr,nullptr);if(!ok(st)){err=ntFail(st,"read");return false;}ULONG n=(ULONG)rs.Information;if(n==0)break;done+=n;}out.resize(done);return true;
}

static bool checkFinal(HANDLE parent,const std::wstring& finalName,bool overwrite,bool& exists,Failure& err){
  exists=false;bool missing=false;HANDLE probe=nullptr;if(!openAnyChild(parent,finalName,false,probe,err,missing)){if(missing)return true;return false;}exists=true;ULONG attrs=0;if(!queryAttrs(probe,attrs,err)){NtClose(probe);return false;}NtClose(probe);probe=nullptr;
  if(attrs&ATTR_REPARSE){err=fail("SYMLINK_DENIED","final reparse point forbidden");return false;}if(attrs&ATTR_DIRECTORY){err=fail("IS_DIR","final is directory");return false;}if(!overwrite){err=fail("NEEDS_CONFIRM","destination exists; explicit confirmation + overwrite required");return false;}return true;
}

static void tempName(std::wstring& name){wchar_t rnd[32];unsigned seed=(unsigned)GetCurrentProcessId()^(unsigned)GetTickCount();for(int i=0;i<4;i++){seed=seed*1664525u+1013904223u;swprintf(rnd+i*4,5,L"%04x",(unsigned)(seed&0xffff));}name=L".mufassir-";name+=std::wstring(rnd,16);name+=L".tmp";}

static bool writeTempAndRename(HANDLE parent,const std::wstring& finalName,const std::vector<unsigned char>& data,bool overwrite,Failure& err){
  bool exists=false;if(!checkFinal(parent,finalName,overwrite,exists,err))return false;(void)exists;
  std::wstring tmpName;tempName(tmpName);UNICODE_STRING tname;RtlInitUnicodeString(&tname,tmpName.c_str());OBJECT_ATTRIBUTES toa=objAttr(parent,&tname);IO_STATUS_BLOCK ios{};
  HANDLE tmp=nullptr;NTSTATUS st=NtCreateFile(&tmp,FILE_WRITE_DATA|FILE_WRITE_ATTRIBUTES|SYNCHRONIZE|DELETE,&toa,&ios,nullptr,FILE_ATTRIBUTE_TEMPORARY,SHARE_RW,FILE_CREATE_X,FILE_NON_DIRECTORY_FILE|FILE_OPEN_REPARSE_POINT|FILE_SYNCHRONOUS_IO_NONALERT,nullptr,0);if(!ok(st)){err=ntFail(st,"temporary create");return false;}
  bool good=false;size_t done=0;
  while(done<data.size()){ULONG chunk=(ULONG)std::min<size_t>(data.size()-done,1024*1024);ULONG wrote=0;IO_STATUS_BLOCK ws{};st=NtWriteFile(tmp,nullptr,nullptr,nullptr,&ws,(PVOID)(data.data()+done),chunk,nullptr,nullptr);if(!ok(st)){err=ntFail(st,"temporary write");goto cleanup;}ULONG n=(ULONG)ws.Information;if(n==0){err=fail("ERROR","short write");goto cleanup;}done+=n;}
  {IO_STATUS_BLOCK fs{};NtFlushBuffersFile(tmp,&fs);}NtClose(tmp);tmp=nullptr;
  {UNICODE_STRING renName;RtlInitUnicodeString(&renName,tmpName.c_str());OBJECT_ATTRIBUTES renoa=objAttr(parent,&renName);IO_STATUS_BLOCK opens{};st=NtCreateFile(&tmp,DELETE|SYNCHRONIZE,&renoa,&opens,nullptr,0,SHARE_RW,FILE_OPEN_X,FILE_NON_DIRECTORY_FILE|FILE_OPEN_REPARSE_POINT,nullptr,0);if(!ok(st)){err=ntFail(st,"temporary reopen");goto cleanup;}}
  {size_t nameBytes=finalName.size()*sizeof(WCHAR);size_t total=sizeof(FILE_RENAME_INFORMATION_X)+nameBytes;std::vector<unsigned char> buf(total);auto* ri=(FILE_RENAME_INFORMATION_X*)buf.data();ri->ReplaceIfExists=overwrite?TRUE:FALSE;ri->RootDirectory=parent;ri->FileNameLength=(ULONG)nameBytes;memcpy(ri->FileName,finalName.c_str(),nameBytes);IO_STATUS_BLOCK rs{};st=NtSetInformationFile(tmp,&rs,ri,(ULONG)total,CLASS_RENAME);if(!ok(st)){if(st==ST_NAME_COLLISION){err=fail("NEEDS_CONFIRM","destination exists; explicit confirmation + overwrite required");}else err=ntFail(st,"atomic rename");goto cleanup;}}
  good=true;
cleanup:
  if(tmp)NtClose(tmp);tmp=nullptr;if(!good){UNICODE_STRING cname;RtlInitUnicodeString(&cname,tmpName.c_str());OBJECT_ATTRIBUTES coa=objAttr(parent,&cname);NtDeleteFile(&coa);}return good;
}

// ---- append-only log ----
static bool appendRel(HANDLE root,const std::vector<std::wstring>& segs,const std::vector<unsigned char>& data,Failure& err){
  if(segs.empty()){err=fail("PATH_INVALID","empty log path");return false;}Scope chain;HANDLE parent=root;std::vector<std::wstring> dirs(segs.begin(),segs.end()-1);std::wstring finalName=segs.back();
  for(const auto& seg:dirs){if(!validComponent(seg)){err=fail("PATH_INVALID","invalid log component");return false;}HANDLE h=nullptr;if(!openChildDir(parent,seg,true,h,err,true))return false;chain.add(h);parent=h;}
  if(!validComponent(finalName)){err=fail("PATH_INVALID","invalid log filename");return false;}UNICODE_STRING n;RtlInitUnicodeString(&n,finalName.c_str());OBJECT_ATTRIBUTES oa=objAttr(parent,&n);IO_STATUS_BLOCK ios{};HANDLE h=nullptr;
  NTSTATUS st=NtCreateFile(&h,FILE_READ_ATTRIBUTES|FILE_APPEND_DATA|FILE_WRITE_DATA|SYNCHRONIZE,&oa,&ios,nullptr,0,SHARE_RW,FILE_OPEN_IF_X,FILE_NON_DIRECTORY_FILE|FILE_OPEN_REPARSE_POINT|FILE_SYNCHRONOUS_IO_NONALERT,nullptr,0);if(!ok(st)){err=ntFail(st,"append log open");return false;}
  ULONG attrs=0;if(!queryAttrs(h,attrs,err)){NtClose(h);return false;}if(attrs&ATTR_REPARSE){NtClose(h);err=fail("SYMLINK_DENIED","log reparse point forbidden");return false;}if(attrs&ATTR_DIRECTORY){NtClose(h);err=fail("IS_DIR","log is directory");return false;}
  FILE_STANDARD_INFORMATION_X logInfo{};IO_STATUS_BLOCK qios{};st=NtQueryInformationFile(h,&qios,&logInfo,sizeof(logInfo),CLASS_STANDARD);if(!ok(st)){NtClose(h);err=ntFail(st,"log size query");return false;}if(logInfo.EndOfFile.QuadPart>2ll*1024*1024){FILE_END_OF_FILE_INFORMATION_X eof{};eof.EndOfFile.QuadPart=0;IO_STATUS_BLOCK tios{};st=NtSetInformationFile(h,&tios,&eof,sizeof(eof),(FILE_INFORMATION_CLASS)20);if(!ok(st)){NtClose(h);err=ntFail(st,"log rotation");return false;}}
  size_t done=0;while(done<data.size()){ULONG chunk=(ULONG)std::min<size_t>(data.size()-done,1024*1024);ULONG wrote=0;IO_STATUS_BLOCK ws{};st=NtWriteFile(h,nullptr,nullptr,nullptr,&ws,(PVOID)(data.data()+done),chunk,nullptr,nullptr);if(!ok(st)){err=ntFail(st,"append log write");NtClose(h);return false;}ULONG k=(ULONG)ws.Information;if(k==0){err=fail("ERROR","short append");NtClose(h);return false;}done+=k;}{IO_STATUS_BLOCK fs{};NtFlushBuffersFile(h,&fs);}NtClose(h);return true;
}

// ---- directory enumeration ----
static bool handlePath(HANDLE h,std::wstring& out,Failure& err){std::vector<wchar_t> buf(32768);DWORD n=GetFinalPathNameByHandleW(h,buf.data(),(DWORD)buf.size(),FILE_NAME_NORMALIZED|VOLUME_NAME_DOS);if(n==0||n>=buf.size()){err=fail("ERROR","GetFinalPathNameByHandle failed");return false;}out.assign(buf.data(),n);return true;}

struct Entry { std::wstring name; bool directory=false; bool reparse=false; uint64_t size=0; };
static bool listDir(HANDLE dir,std::vector<Entry>& entries,Failure& err){
  std::wstring base;if(!handlePath(dir,base,err))return false;if(!base.empty()&&base.back()!=L'\\'&&base.back()!=L'/')base+=L'\\';std::wstring pattern=base+L"*";WIN32_FIND_DATAW fd{};HANDLE find=FindFirstFileW(pattern.c_str(),&fd);if(find==INVALID_HANDLE_VALUE){DWORD e=GetLastError();if(e==ERROR_FILE_NOT_FOUND||e==ERROR_NO_MORE_FILES)return true;err=fail("ERROR","directory enumeration failed");return false;}
  do{std::wstring name=fd.cFileName;if(name==L"."||name==L"..")continue;Entry ent;ent.name=name;ent.directory=(fd.dwFileAttributes&ATTR_DIRECTORY)!=0;ent.reparse=(fd.dwFileAttributes&ATTR_REPARSE)!=0;ent.size=((uint64_t)fd.nFileSizeHigh<<32)|fd.nFileSizeLow;entries.push_back(ent);}while(FindNextFileW(find,&fd));DWORD e=GetLastError();FindClose(find);if(e!=ERROR_NO_MORE_FILES){err=fail("ERROR","directory enumeration failed");return false;}return true;
}

static bool dispositionDelete(HANDLE h,Failure& err,const std::string& what){FILE_DISPOSITION_INFORMATION_X d{};d.DeleteFile=TRUE;IO_STATUS_BLOCK ios{};NTSTATUS st=NtSetInformationFile(h,&ios,&d,sizeof(d),CLASS_DISPOSITION);if(!ok(st)){err=ntFail(st,what);return false;}return true;}

static bool deleteChildRecursive(HANDLE parent,const std::wstring& name,bool recursive,Failure& err){
  if(!validComponent(name)){err=fail("PATH_INVALID","invalid component");return false;}bool missing=false;HANDLE h=nullptr;if(!openAnyChild(parent,name,false,h,err,missing)){if(missing)err=fail("ERROR","not found");return false;}bool good=false;ULONG attrs=0;if(!queryAttrs(h,attrs,err))goto done;if(attrs&ATTR_REPARSE){err=fail("SYMLINK_DENIED","reparse point forbidden");goto done;}if(attrs&ATTR_DIRECTORY&&recursive){std::vector<Entry> entries;if(!listDir(h,entries,err))goto done;for(const auto& e:entries){if(!deleteChildRecursive(h,e.name,true,err))goto done;}}good=dispositionDelete(h,err,"delete "+utf8(name));
done:
  if(h)NtClose(h);return good;
}

static void emitOk(const std::string& extra=""){std::cout<<"{\"ok\":true";if(!extra.empty())std::cout<<","<<extra;std::cout<<"}";}
static void emitErr(const Failure& e){std::cout<<"{\"ok\":false,\"code\":"<<jsonEscape(e.code.empty()?"ERROR":e.code)<<",\"message\":"<<jsonEscape(e.message.empty()?"native safe-fs error":e.message)<<"}";}

int main(){
  try{
    std::string input((std::istreambuf_iterator<char>(std::cin)),std::istreambuf_iterator<char>());std::string op,rootS,rel,dataB64,appendB64;bool overwrite=false,recursive=false,confirm=false;
    getString(input,"op",op);getString(input,"root",rootS);getString(input,"rel",rel);getString(input,"dataBase64",dataB64);getString(input,"appendBase64",appendB64);getBool(input,"overwrite",overwrite);getBool(input,"recursive",recursive);getBool(input,"confirm",confirm);(void)appendB64;(void)confirm;
    if(op.empty()||rootS.empty()){emitErr(fail("ERROR","op + root required"));return 0;}if(rel.find('\0')!=std::string::npos){emitErr(fail("PATH_NUL","NUL forbidden"));return 0;}
    std::vector<std::wstring> segs=splitRel(rel);for(const auto& seg:segs){if(!validComponent(seg)){emitErr(fail("PATH_INVALID","invalid component"));return 0;}}
    Failure err;Scope rootScope;HANDLE root=openRoot(wide(rootS),op,rootScope,err);if(!root){emitErr(err);return 0;}
    bool good=false;
    if(op=="list"){Scope scope;HANDLE dir=nullptr;if(!holdDir(root,segs,scope,dir,err))goto done;std::vector<Entry> entries;if(!listDir(dir,entries,err))goto done;std::sort(entries.begin(),entries.end(),[](const Entry&a,const Entry&b){return utf8(a.name)<utf8(b.name);});std::string out="\"entries\":[";bool first=true;std::string relPrefix=rel;for(const auto& e:entries){if(!first)out+=",";first=false;std::string childRel=relPrefix.empty()?utf8(e.name):relPrefix+"/"+utf8(e.name);out+="{";out+="\"name\":"+jsonEscape(utf8(e.name));out+=",\"kind\":"+std::string(e.directory?"\"directory\"":"\"file\"");out+=",\"size\":"+std::to_string(e.size);out+=",\"symlink\":"+std::string(e.reparse?"true":"false");out+=",\"path\":"+jsonEscape(childRel);out+="}";}out+="]";if(!good){}emitOk(out);good=true;goto done;}
    if(op=="read"){if(segs.empty()){err=fail("PATH_INVALID","empty path");goto done;}Scope scope;HANDLE parent=nullptr;if(!holdParent(root,segs,false,false,scope,parent,err))goto done;UNICODE_STRING n;RtlInitUnicodeString(&n,segs.back().c_str());OBJECT_ATTRIBUTES oa=objAttr(parent,&n);IO_STATUS_BLOCK ios{};HANDLE h=nullptr;NTSTATUS st=NtCreateFile(&h,FILE_READ_DATA|FILE_READ_ATTRIBUTES|SYNCHRONIZE,&oa,&ios,nullptr,0,SHARE_RW,FILE_OPEN_X,FILE_NON_DIRECTORY_FILE|FILE_OPEN_REPARSE_POINT|FILE_SYNCHRONOUS_IO_NONALERT,nullptr,0);if(!ok(st)){err=ntFail(st,"open read");goto done;}{ULONG attrs=0;if(!queryAttrs(h,attrs,err)){NtClose(h);goto done;}if(attrs&ATTR_REPARSE){NtClose(h);err=fail("SYMLINK_DENIED","final reparse point forbidden");goto done;}if(attrs&ATTR_DIRECTORY){NtClose(h);err=fail("NOT_FILE","is directory");goto done;}}std::vector<unsigned char> bytes;if(!readHandle(h,bytes,64ull*1024*1024,err)){NtClose(h);goto done;}NtClose(h);emitOk(std::string("\"base64\":")+jsonEscape(b64enc(bytes))+",\"bytes\":"+std::to_string(bytes.size()));good=true;goto done;}
    if(op=="write"){if(segs.empty()){err=fail("PATH_INVALID","empty path");goto done;}std::vector<unsigned char> data;if(!b64dec(dataB64,data)){err=fail("ERROR","invalid base64");goto done;}if(data.size()>64ull*1024*1024){err=fail("TOO_LARGE","file too large");goto done;}Scope scope;HANDLE parent=nullptr;if(!holdParent(root,segs,true,true,scope,parent,err))goto done;if(!validComponent(segs.back())){err=fail("PATH_INVALID","invalid final component");goto done;}if(!writeTempAndRename(parent,segs.back(),data,overwrite,err))goto done;emitOk(std::string("\"bytes\":")+std::to_string(data.size()));good=true;goto done;}
    if(op=="mkdir"){if(segs.empty()){err=fail("PATH_INVALID","empty path");goto done;}Scope scope;std::vector<std::wstring> target=segs;target.pop_back();HANDLE parent=nullptr;if(!holdParent(root,segs,true,true,scope,parent,err))goto done;/* holdParent created only missing parents; create final directory */bool already=false;HANDLE h=nullptr;if(!openChildDir(parent,segs.back(),true,h,err,true))goto done;scope.add(h);emitOk();good=true;(void)already;(void)target;goto done;}
    if(op=="delete"){if(segs.empty()){err=fail("PATH_ROOT","cannot delete root");goto done;}Scope scope;HANDLE parent=nullptr;if(!holdParent(root,segs,false,true,scope,parent,err))goto done;if(!deleteChildRecursive(parent,segs.back(),recursive,err))goto done;emitOk();good=true;goto done;}
    if(op=="append"){if(segs.empty()){err=fail("PATH_INVALID","empty log path");goto done;}std::vector<unsigned char> bytes;if(!b64dec(dataB64,bytes)){err=fail("ERROR","invalid base64");goto done;}if(!appendRel(root,segs,bytes,err))goto done;emitOk();good=true;goto done;}
    err=fail("ERROR","unknown op");goto done;
done:
    if(!good)emitErr(err);return 0;
  }catch(const FailureErr& f){emitErr(f);}catch(const std::exception& e){emitErr(fail("ERROR",e.what()));}catch(...){emitErr(fail("ERROR","native helper exception"));}return 0;
}

#endif
