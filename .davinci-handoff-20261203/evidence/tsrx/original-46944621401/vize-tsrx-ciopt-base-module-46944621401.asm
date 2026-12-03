
<stdin>:	file format elf64-x86-64

Disassembly of section .text:

0000000000457f30 <vize_l4::lang::tsrx::dom::module>:
  457f30:      	pushq	%rbp
  457f31:      	pushq	%r15
  457f33:      	pushq	%r14
  457f35:      	pushq	%r13
  457f37:      	pushq	%r12
  457f39:      	pushq	%rbx
  457f3a:      	subq	$0x738, %rsp            # imm = 0x738
  457f41:      	movq	%rcx, %r14
  457f44:      	movq	%rsi, 0x3d0(%rsp)
  457f4c:      	movq	%rdi, 0x20(%rsp)
  457f51:      	movq	0x28(%rdx), %rax
  457f55:      	movq	%rax, 0x18(%rsp)
  457f5a:      	movq	0x30(%rdx), %rax
  457f5e:      	movq	%rax, 0x10(%rsp)
  457f63:      	movq	0x8(%rcx), %rbp
  457f67:      	movq	0x10(%rcx), %rbx
  457f6b:      	leaq	0x120(%rsp), %rdi
  457f73:      	movq	%rdx, (%rsp)
  457f77:      	movq	%rdx, %rsi
  457f7a:      	movq	%rbp, %rdx
  457f7d:      	movq	%rbx, %rcx
  457f80:      	callq	0x4bfd40 <vize_l4::lang::tsrx::component::collect>
  457f85:      	cmpq	$-0x1, 0x120(%rsp)
  457f8e:      	je	0x457feb <vize_l4::lang::tsrx::dom::module+0xbb>
  457f90:      	movq	0x130(%rsp), %r12
  457f98:      	movdqu	0x120(%rsp), %xmm0
  457fa1:      	movdqa	%xmm0, 0x240(%rsp)
  457faa:      	movq	%r12, 0x250(%rsp)
  457fb2:      	testq	%r12, %r12
  457fb5:      	je	0x45808a <vize_l4::lang::tsrx::dom::module+0x15a>
  457fbb:      	movq	%r12, %rax
  457fbe:      	shlq	$0x5, %rax
  457fc2:      	leaq	(%rax,%rax,2), %r15
  457fc6:      	movq	%r15, %rdi
  457fc9:      	callq	*0xac3c9(%rip)          # 0x504398 <writev+0x504398>
  457fcf:      	testq	%rax, %rax
  457fd2:      	jne	0x45808f <vize_l4::lang::tsrx::dom::module+0x15f>
  457fd8:      	movl	$0x8, %edi
  457fdd:      	movq	%r15, %rsi
  457fe0:      	callq	*0xac3fa(%rip)          # 0x5043e0 <writev+0x5043e0>
  457fe6:      	jmp	0x45ac21 <vize_l4::lang::tsrx::dom::module+0x2cf1>
  457feb:      	movl	0x128(%rsp), %esi
  457ff2:      	movl	0x12c(%rsp), %edx
  457ff9:      	movl	0x130(%rsp), %ecx
  458000:      	leaq	0x440(%rsp), %rdi
  458008:      	callq	0x4b6f60 <<vize_l4::lang::tsrx::Failure>::emit>
  45800d:      	movq	0x450(%rsp), %rax
  458015:      	movdqu	0x440(%rsp), %xmm0
  45801e:      	movdqa	%xmm0, 0x620(%rsp)
  458027:      	movq	%rax, 0x630(%rsp)
  45802f:      	movq	0x20(%rsp), %rcx
  458034:      	movq	%rax, 0x18(%rcx)
  458038:      	movdqu	%xmm0, 0x8(%rcx)
  45803d:      	movq	$0x1, (%rcx)
  458044:      	testq	%rbx, %rbx
  458047:      	je	0x458078 <vize_l4::lang::tsrx::dom::module+0x148>
  458049:      	movl	$0x1, %r12d
  45804f:      	subq	%rbx, %r12
  458052:      	movq	%rbp, %r15
  458055:      	nopw	%cs:(%rax,%rax)
  458060:      	movq	%r15, %rdi
  458063:      	callq	0x477180 <core::ptr::drop_glue::<vize_l2::lang::tsrx::TsrxRegion> (.llvm.1780894709647978325)>
  458068:      	addq	$0x120, %r15            # imm = 0x120
  45806f:      	incq	%r12
  458072:      	cmpq	$0x1, %r12
  458076:      	jne	0x458060 <vize_l4::lang::tsrx::dom::module+0x130>
  458078:      	cmpq	$0x0, (%r14)
  45807c:      	je	0x45ab1b <vize_l4::lang::tsrx::dom::module+0x2beb>
  458082:      	movq	%rbp, %rdi
  458085:      	jmp	0x45ab15 <vize_l4::lang::tsrx::dom::module+0x2be5>
  45808a:      	movl	$0x8, %eax
  45808f:      	movq	0x248(%rsp), %rcx
  458097:      	imulq	$0x78, %r12, %rdi
  45809b:      	leaq	(%rcx,%rdi), %rdx
  45809f:      	leaq	(%rbx,%rbx,8), %rsi
  4580a3:      	shlq	$0x5, %rsi
  4580a7:      	addq	%rbp, %rsi
  4580aa:      	movq	%r12, 0xb0(%rsp)
  4580b2:      	movq	%rax, 0xb8(%rsp)
  4580ba:      	movq	$0x0, 0xc0(%rsp)
  4580c6:      	movq	(%r14), %rax
  4580c9:      	pxor	%xmm0, %xmm0
  4580cd:      	movdqu	%xmm0, 0xf8(%rsp)
  4580d6:      	movq	%rdx, 0xd0(%rsp)
  4580de:      	movq	%rbp, 0xd8(%rsp)
  4580e6:      	movq	%rax, 0x108(%rsp)
  4580ee:      	movq	%rax, 0xe8(%rsp)
  4580f6:      	movq	%rsi, 0xf0(%rsp)
  4580fe:      	testq	%r12, %r12
  458101:      	je	0x458ee2 <vize_l4::lang::tsrx::dom::module+0xfb2>
  458107:      	movq	%rsi, 0x260(%rsp)
  45810f:      	leaq	0x270(%rsp), %rax
  458117:      	movq	%rax, %xmm0
  45811c:      	pshufd	$0x44, %xmm0, %xmm0     # xmm0 = xmm0[0,1,0,1]
  458121:      	movdqa	-0x412c59(%rip), %xmm1  # 0x454d0 <anon.f66c6e6888ea2b1cca1a5c4361b958af.107.llvm.12275184915822609776+0x40>
  458129:      	paddq	%xmm0, %xmm1
  45812d:      	movdqa	%xmm1, 0x590(%rsp)
  458136:      	paddq	-0x41364e(%rip), %xmm0  # 0x44af0 <anon.f60018f609d78f66defa26c105c9bb61.8.llvm.16824238009372625159+0x40>
  45813e:      	movdqa	%xmm0, 0x5a0(%rsp)
  458147:      	movq	0xe0(%rsp), %rax
  45814f:      	shlq	$0x5, %rbx
  458153:      	leaq	(%rbx,%rbx,8), %rdx
  458157:      	movq	%rdx, 0x268(%rsp)
  45815f:      	addq	$0x78, %rcx
  458163:      	movq	$0x0, 0xa8(%rsp)
  45816f:      	xorl	%r13d, %r13d
  458172:      	movq	%rbp, %rbx
  458175:      	movq	%rbp, 0x110(%rsp)
  45817d:      	movq	%rcx, %r12
  458180:      	movq	0x268(%rsp), %r14
  458188:      	subq	%r13, %r14
  45818b:      	je	0x458f59 <vize_l4::lang::tsrx::dom::module+0x1029>
  458191:      	movq	%rbx, 0x30(%rsp)
  458196:      	movq	(%rbp,%r13), %rbx
  45819b:      	cmpq	$-0x1, %rbx
  45819f:      	je	0x458f66 <vize_l4::lang::tsrx::dom::module+0x1036>
  4581a5:      	movq	%rdi, 0x258(%rsp)
  4581ad:      	leaq	0x8(,%r13), %rsi
  4581b5:      	addq	%rbp, %rsi
  4581b8:      	movl	$0x118, %edx            # imm = 0x118
  4581bd:      	leaq	0x128(%rsp), %rdi
  4581c5:      	callq	*0xac1ed(%rip)          # 0x5043b8 <writev+0x5043b8>
  4581cb:      	movq	%rbx, 0x120(%rsp)
  4581d3:      	movq	-0x30(%r12), %rax
  4581d8:      	movl	0x230(%rsp), %edx
  4581df:      	movl	0x234(%rsp), %ecx
  4581e6:      	cmpl	%edx, 0x10(%rax)
  4581e9:      	jne	0x458ef6 <vize_l4::lang::tsrx::dom::module+0xfc6>
  4581ef:      	cmpl	%ecx, 0x14(%rax)
  4581f2:      	jne	0x458ef6 <vize_l4::lang::tsrx::dom::module+0xfc6>
  4581f8:      	leaq	-0x78(%r12), %r15
  4581fd:      	leaq	0x318(%rsp), %rdi
  458205:      	movq	(%rsp), %rsi
  458209:      	movq	%r15, %rdx
  45820c:      	callq	0x4d3c50 <<vize_l4::lang::tsrx::names::Names>::of_component>
  458211:      	cmpq	$0x0, -0x10(%r12)
  458217:      	jne	0x458234 <vize_l4::lang::tsrx::dom::module+0x304>
  458219:      	movq	-0x30(%r12), %rax
  45821e:      	cmpl	$0x2, (%rax)
  458221:      	jne	0x45972c <vize_l4::lang::tsrx::dom::module+0x17fc>
  458227:      	movq	0x8(%rax), %rcx
  45822b:      	cmpl	$-0x1, (%rcx)
  45822e:      	je	0x45972c <vize_l4::lang::tsrx::dom::module+0x17fc>
  458234:      	movq	%r12, 0x8(%rsp)
  458239:      	leaq	0x620(%rsp), %rdi
  458241:      	leaq	0x318(%rsp), %rsi
  458249:      	callq	0x4d3dc0 <<vize_l4::lang::tsrx::names::Names>::free>
  45824e:      	movq	%r15, 0x40(%rsp)
  458253:      	movq	0x628(%rsp), %r12
  45825b:      	movq	0x630(%rsp), %rax
  458263:      	shlq	$0x4, %rax
  458267:      	addq	%r12, %rax
  45826a:      	movq	%r12, 0x270(%rsp)
  458272:      	movq	%rax, 0x278(%rsp)
  45827a:      	leaq	0x40(%rsp), %rcx
  45827f:      	movq	%rcx, 0x280(%rsp)
  458287:      	movq	%r12, 0x440(%rsp)
  45828f:      	movq	%rax, 0x448(%rsp)
  458297:      	movq	%r15, 0x450(%rsp)
  45829f:      	leaq	0x5d0(%rsp), %rdi
  4582a7:      	leaq	0x270(%rsp), %rsi
  4582af:      	leaq	0x440(%rsp), %rdx
  4582b7:      	movl	$0x1, %ecx
  4582bc:      	callq	0x474880 <<vize_l4::targets::dom::artifact::options::BindingTable>::new::<core::iter::adapters::map::Map<core::slice::iter::Iter<&str>, vize_l4::lang::tsrx::dom::bindings::{closure#1}>, core::iter::adapters::filter_map::FilterMap<core::slice::iter::Iter<&str>, vize_l4::lang::tsrx::dom::bindings::{closure#2}>>>
  4582c1:      	cmpq	$0x0, 0x620(%rsp)
  4582ca:      	je	0x4582d5 <vize_l4::lang::tsrx::dom::module+0x3a5>
  4582cc:      	movq	%r12, %rdi
  4582cf:      	callq	*0xac0d3(%rip)          # 0x5043a8 <writev+0x5043a8>
  4582d5:      	movl	0x228(%rsp), %ebx
  4582dc:      	movl	$0x108, %edx            # imm = 0x108
  4582e1:      	leaq	0x440(%rsp), %r15
  4582e9:      	movq	%r15, %rdi
  4582ec:      	leaq	0x120(%rsp), %rsi
  4582f4:      	callq	*0xac0be(%rip)          # 0x5043b8 <writev+0x5043b8>
  4582fa:      	movq	0x3d0(%rsp), %rax
  458302:      	movq	%rax, 0x578(%rsp)
  45830a:      	movl	%ebx, 0x58c(%rsp)
  458311:      	movq	$0x0, 0x548(%rsp)
  45831d:      	movq	$0x8, 0x550(%rsp)
  458329:      	pxor	%xmm0, %xmm0
  45832d:      	leaq	0x548(%rsp), %rax
  458335:      	movdqu	%xmm0, 0x10(%rax)
  45833a:      	movq	$0x8, 0x568(%rsp)
  458346:      	movq	$0x0, 0x570(%rsp)
  458352:      	movl	$0x0, 0x40(%rax)
  458359:      	movq	$0x1000000, 0x38(%rax)  # imm = 0x1000000
  458361:      	movq	$0x0, 0x270(%rsp)
  45836d:      	movq	$0x8, 0x278(%rsp)
  458379:      	movq	$0x0, 0x280(%rsp)
  458385:      	movb	$0x0, 0x288(%rsp)
  45838d:      	movups	0xaa114(%rip), %xmm0    # 0x5024a8 <anon.41ae671dfb6753abe64938569cb21b0d.69.llvm.14327295078151422005+0x208>
  458394:      	leaq	0x2b8(%rsp), %rax
  45839c:      	movups	%xmm0, 0x10(%rax)
  4583a0:      	movups	0xaa0f1(%rip), %xmm1    # 0x502498 <anon.41ae671dfb6753abe64938569cb21b0d.69.llvm.14327295078151422005+0x1f8>
  4583a7:      	movups	%xmm1, (%rax)
  4583aa:      	movups	%xmm0, 0x30(%rax)
  4583ae:      	movups	%xmm1, 0x20(%rax)
  4583b2:      	movups	%xmm0, 0x50(%rax)
  4583b6:      	movups	%xmm1, 0x40(%rax)
  4583ba:      	movq	$-0x1, 0x290(%rsp)
  4583c6:      	movzbl	0x540(%rsp), %eax
  4583ce:      	movl	%eax, %ecx
  4583d0:      	shrl	%ecx
  4583d2:      	andl	$0x2, %ecx
  4583d5:      	shrl	$0x2, %eax
  4583d8:      	andl	$0x4, %eax
  4583db:      	orl	%ecx, %eax
  4583dd:      	imulq	$0xa8, %rax, %rax
  4583e4:      	leaq	0xa77bd(%rip), %rdx     # 0x4ffba8 <vize_l1_to_l2::pass::plan::PLANS (.llvm.974763396064454379)>
  4583eb:      	leaq	(%rdx,%rax), %rcx
  4583ef:      	movq	0xa0(%rax,%rdx), %rax
  4583f7:      	leaq	-0x3db6be(%rip), %rdx   # 0x7cd40 <anon.f659cea20f745761d2b486e7610a0cc1.0.llvm.974763396064454379>
  4583fe:      	movq	%rdx, 0x360(%rsp)
  458406:      	movq	$0x2, 0x368(%rsp)
  458412:      	movq	%rcx, 0x370(%rsp)
  45841a:      	movq	%rax, 0x378(%rsp)
  458422:      	leaq	0x270(%rsp), %rax
  45842a:      	movq	%rax, 0x40(%rsp)
  45842f:      	movaps	0x590(%rsp), %xmm0
  458437:      	movups	%xmm0, 0x58(%rsp)
  45843c:      	movaps	0x5a0(%rsp), %xmm0
  458444:      	movups	%xmm0, 0x48(%rsp)
  458449:      	movq	%r15, 0x68(%rsp)
  45844e:      	leaq	0x3f(%rsp), %rsi
  458453:      	movq	%rsi, 0x70(%rsp)
  458458:      	leaq	0x360(%rsp), %rdi
  458460:      	leaq	0x40(%rsp), %rdx
  458465:      	movq	0x8(%rsp), %r15
  45846a:      	callq	0x4abdf0 <vize_l0::pass::observer::run_pipeline_remarked::<vize_l0::pass::observer::NoObserver, vize_l1_to_l2::pass::run_transform_with_pass_hook<vize_l0::pass::observer::NoObserver, vize_l1_to_l2::pass::run_transform_with_profile<vize_l0::pass::observer::NoObserver>::{closure#0}>::{closure#0}>>
  45846f:      	testq	%rax, %rax
  458472:      	je	0x45851b <vize_l4::lang::tsrx::dom::module+0x5eb>
  458478:      	movq	%rdx, %r10
  45847b:      	subq	$0x8, %rsp
  45847f:      	leaq	0x48(%rsp), %rdi
  458484:      	movq	0xae7d5(%rip), %rsi     # 0x506c60 <writev+0x506c60>
  45848b:      	movl	$0x2, %edx
  458490:      	xorl	%ecx, %ecx
  458492:      	xorl	%r8d, %r8d
  458495:      	movq	%rax, %r9
  458498:      	pushq	%r10
  45849a:      	callq	0x37d470 <<vize_l0::diag::Diagnostic>::legacy_error::<&str>>
  45849f:      	addq	$0x10, %rsp
  4584a3:      	movq	0x558(%rsp), %rbx
  4584ab:      	cmpq	0x548(%rsp), %rbx
  4584b3:      	jne	0x4584c3 <vize_l4::lang::tsrx::dom::module+0x593>
  4584b5:      	leaq	0x548(%rsp), %rdi
  4584bd:      	callq	*0xae7dd(%rip)          # 0x506ca0 <writev+0x506ca0>
  4584c3:      	movq	0x550(%rsp), %rax
  4584cb:      	imulq	$0x58, %rbx, %rcx
  4584cf:      	movq	0x90(%rsp), %rdx
  4584d7:      	movq	%rdx, 0x50(%rax,%rcx)
  4584dc:      	movups	0x80(%rsp), %xmm0
  4584e4:      	movups	%xmm0, 0x40(%rax,%rcx)
  4584e9:      	movups	0x40(%rsp), %xmm0
  4584ee:      	movups	0x50(%rsp), %xmm1
  4584f3:      	movups	0x60(%rsp), %xmm2
  4584f8:      	movups	0x70(%rsp), %xmm3
  4584fd:      	movups	%xmm3, 0x30(%rax,%rcx)
  458502:      	movups	%xmm2, 0x20(%rax,%rcx)
  458507:      	movups	%xmm1, 0x10(%rax,%rcx)
  45850c:      	movups	%xmm0, (%rax,%rcx)
  458510:      	incq	%rbx
  458513:      	movq	%rbx, 0x558(%rsp)
  45851b:      	movl	$0xa8, %edx
  458520:      	leaq	0x620(%rsp), %r12
  458528:      	movq	%r12, %rdi
  45852b:      	leaq	0x270(%rsp), %rbx
  458533:      	movq	%rbx, %rsi
  458536:      	callq	*0xabe7c(%rip)          # 0x5043b8 <writev+0x5043b8>
  45853c:      	movups	-0x48(%r15), %xmm0
  458541:      	leaq	-0x3d0130(%rip), %rax   # 0x88418 <anon.927d0ebd0d268b60148ab5cbcc890fcf.139.llvm.6350790402596999557+0x9e>
  458548:      	movq	%rax, 0x2a0(%rsp)
  458550:      	movq	$0x3, 0x2a8(%rsp)
  45855c:      	leaq	-0x3d0148(%rip), %rax   # 0x8841b <anon.927d0ebd0d268b60148ab5cbcc890fcf.139.llvm.6350790402596999557+0xa1>
  458563:      	movq	%rax, 0x2b0(%rsp)
  45856b:      	movq	$0x3, 0x2b8(%rsp)
  458577:      	movups	%xmm0, 0x270(%rsp)
  45857f:      	movq	$0x0, 0x280(%rsp)
  45858b:      	movq	$0x0, 0x290(%rsp)
  458597:      	movabsq	$0x10001000101, %rax    # imm = 0x10001000101
  4585a1:      	movq	%rax, 0x2e0(%rsp)
  4585a9:      	movq	$0x8, 0x2c0(%rsp)
  4585b5:      	xorps	%xmm0, %xmm0
  4585b8:      	leaq	0x2b8(%rsp), %rax
  4585c0:      	movups	%xmm0, 0x10(%rax)
  4585c4:      	leaq	0x5d0(%rsp), %rax
  4585cc:      	movq	%rax, 0x2d8(%rsp)
  4585d4:      	leaq	0x40(%rsp), %rdi
  4585d9:      	leaq	0x440(%rsp), %rsi
  4585e1:      	movq	%r12, %rdx
  4585e4:      	movq	%rbx, %rcx
  4585e7:      	callq	0x4ae050 <vize_l4::targets::dom::artifact::run::emit_dom_with_options::<alloc::vec::Vec<vize_l2::provenance::ProvenanceRecord>>>
  4585ec:      	movzbl	0x9f(%rsp), %ebx
  4585f4:      	cmpb	$-0x1, %bl
  4585f7:      	je	0x4592dd <vize_l4::lang::tsrx::dom::module+0x13ad>
  4585fd:      	movups	0x8f(%rsp), %xmm0
  458605:      	movups	%xmm0, 0x71f(%rsp)
  45860d:      	movups	0x80(%rsp), %xmm0
  458615:      	movaps	%xmm0, 0x710(%rsp)
  45861d:      	movups	0x40(%rsp), %xmm0
  458622:      	movups	0x50(%rsp), %xmm1
  458627:      	movups	0x60(%rsp), %xmm2
  45862c:      	movups	0x70(%rsp), %xmm3
  458631:      	movaps	%xmm0, 0x3e0(%rsp)
  458639:      	movaps	%xmm1, 0x3f0(%rsp)
  458641:      	movaps	%xmm2, 0x400(%rsp)
  458649:      	movaps	%xmm3, 0x410(%rsp)
  458651:      	movaps	0x710(%rsp), %xmm0
  458659:      	movaps	%xmm0, 0x420(%rsp)
  458661:      	movups	0x71f(%rsp), %xmm0
  458669:      	movups	%xmm0, 0x42f(%rsp)
  458671:      	movups	0x42f(%rsp), %xmm0
  458679:      	movups	%xmm0, 0x3af(%rsp)
  458681:      	movaps	0x420(%rsp), %xmm0
  458689:      	movaps	%xmm0, 0x3a0(%rsp)
  458691:      	movaps	0x3e0(%rsp), %xmm0
  458699:      	movaps	0x3f0(%rsp), %xmm1
  4586a1:      	movaps	0x400(%rsp), %xmm2
  4586a9:      	movaps	0x410(%rsp), %xmm3
  4586b1:      	movaps	%xmm3, 0x390(%rsp)
  4586b9:      	movaps	%xmm2, 0x380(%rsp)
  4586c1:      	movaps	%xmm1, 0x370(%rsp)
  4586c9:      	movaps	%xmm0, 0x360(%rsp)
  4586d1:      	movb	%bl, 0x3bf(%rsp)
  4586d8:      	movq	0x398(%rsp), %rax
  4586e0:      	movzbl	0x3a7(%rsp), %r12d
  4586e9:      	leaq	-0xc0(%r12), %rcx
  4586f1:      	cmpq	$0x18, %rcx
  4586f5:      	movl	$0x18, %edx
  4586fa:      	cmovaeq	%rdx, %rcx
  4586fe:      	cmpq	$0xd8, %r12
  458705:      	cmovaeq	%rax, %rcx
  458709:      	cmpq	0x360(%rsp), %rcx
  458711:      	jne	0x45934d <vize_l4::lang::tsrx::dom::module+0x141d>
  458717:      	movq	%r12, 0x3d8(%rsp)
  45871f:      	movq	%r13, 0xa0(%rsp)
  458727:      	movq	0xa8(%rsp), %rax
  45872f:      	orq	0x388(%rsp), %rax
  458737:      	movq	%rax, 0xa8(%rsp)
  45873f:      	leal	0x40(%rbx), %eax
  458742:      	movzbl	%al, %eax
  458745:      	cmpb	$0x18, %al
  458747:      	movl	$0x18, %ecx
  45874c:      	cmovael	%ecx, %eax
  45874f:      	cmpb	$-0x28, %bl
  458752:      	movq	0x3a8(%rsp), %rcx
  45875a:      	leaq	0x3a8(%rsp), %r12
  458762:      	cmovaeq	%rcx, %r12
  458766:      	movzbl	%al, %r14d
  45876a:      	cmovaeq	0x3b0(%rsp), %r14
  458773:      	movq	0x368(%rsp), %r13
  45877b:      	movq	0x370(%rsp), %r15
  458783:      	movq	0x378(%rsp), %rax
  45878b:      	movq	%rax, 0x118(%rsp)
  458793:      	movq	0x380(%rsp), %rbp
  45879b:      	movabsq	$0x5f202c7874635f28, %rax # imm = 0x5F202C7874635F28
  4587a5:      	movq	%rax, 0x40(%rsp)
  4587aa:      	movabsq	$0x3d20296568636163, %rax # imm = 0x3D20296568636163
  4587b4:      	movq	%rax, 0x48(%rsp)
  4587b9:      	movabsq	$-0x2cffffffff84dfc2, %rax # imm = 0xD3000000007B203E
  4587c3:      	movq	%rax, 0x50(%rsp)
  4587c8:      	movb	$-0x2d, %al
  4587ca:      	cmpq	%r13, %r15
  4587cd:      	movq	%rcx, 0x3c8(%rsp)
  4587d5:      	jb	0x458900 <vize_l4::lang::tsrx::dom::module+0x9d0>
  4587db:      	cmpq	%r14, %r15
  4587de:      	ja	0x458900 <vize_l4::lang::tsrx::dom::module+0x9d0>
  4587e4:      	cmpq	%r14, %r13
  4587e7:      	je	0x458810 <vize_l4::lang::tsrx::dom::module+0x8e0>
  4587e9:      	testq	%r13, %r13
  4587ec:      	je	0x4587f9 <vize_l4::lang::tsrx::dom::module+0x8c9>
  4587ee:      	cmpb	$-0x41, (%r12,%r13)
  4587f3:      	jle	0x458900 <vize_l4::lang::tsrx::dom::module+0x9d0>
  4587f9:      	cmpq	%r14, %r15
  4587fc:      	je	0x458810 <vize_l4::lang::tsrx::dom::module+0x8e0>
  4587fe:      	cmpb	$-0x40, (%r12,%r15)
  458803:      	jl	0x458900 <vize_l4::lang::tsrx::dom::module+0x9d0>
  458809:      	nopl	(%rax)
  458810:      	subq	%r13, %r15
  458813:      	je	0x458900 <vize_l4::lang::tsrx::dom::module+0x9d0>
  458819:      	movabsq	$0x3d20296568636163, %rax # imm = 0x3D20296568636163
  458823:      	leaq	-0x6(%r15), %rax
  458827:      	movabsq	$0x5f202c7874635f28, %rcx # imm = 0x5F202C7874635F28
  458831:      	leaq	0x40(%rsp), %rdi
  458836:      	cmpq	$-0x1a, %rax
  45883a:      	ja	0x458869 <vize_l4::lang::tsrx::dom::module+0x939>
  45883c:      	movq	%r15, %rsi
  45883f:      	callq	0x453c00 <<compact_str::repr::Repr>::reserve>
  458844:      	testb	%al, %al
  458846:      	jne	0x45a382 <vize_l4::lang::tsrx::dom::module+0x2452>
  45884c:      	movzbl	0x57(%rsp), %eax
  458851:      	cmpb	$-0x27, %al
  458853:      	je	0x458ea2 <vize_l4::lang::tsrx::dom::module+0xf72>
  458859:      	cmpb	$-0x28, %al
  45885b:      	movq	0x40(%rsp), %rcx
  458860:      	leaq	0x40(%rsp), %rdi
  458865:      	cmoveq	%rcx, %rdi
  458869:      	movq	%rcx, 0x28(%rsp)
  45886e:      	addq	%r12, %r13
  458871:      	addq	$0x13, %rdi
  458875:      	movq	%r13, %rsi
  458878:      	movq	%r15, %rdx
  45887b:      	callq	*0xabb37(%rip)          # 0x5043b8 <writev+0x5043b8>
  458881:      	addq	$0x13, %r15
  458885:      	movzbl	0x57(%rsp), %eax
  45888a:      	cmpl	$0xd8, %eax
  45888f:      	je	0x4588b8 <vize_l4::lang::tsrx::dom::module+0x988>
  458891:      	cmpl	$0xd9, %eax
  458896:      	jne	0x4588c1 <vize_l4::lang::tsrx::dom::module+0x991>
  458898:      	testq	%r15, %r15
  45889b:      	movq	0x28(%rsp), %rax
  4588a0:      	je	0x4588db <vize_l4::lang::tsrx::dom::module+0x9ab>
  4588a2:      	movq	0x48(%rsp), %rsi
  4588a7:      	cmpq	%rsi, %r15
  4588aa:      	jae	0x4588d5 <vize_l4::lang::tsrx::dom::module+0x9a5>
  4588ac:      	cmpb	$-0x41, (%rax,%r15)
  4588b1:      	jg	0x4588db <vize_l4::lang::tsrx::dom::module+0x9ab>
  4588b3:      	jmp	0x45aba5 <vize_l4::lang::tsrx::dom::module+0x2c75>
  4588b8:      	movq	%r15, 0x48(%rsp)
  4588bd:      	movb	$-0x28, %al
  4588bf:      	jmp	0x458900 <vize_l4::lang::tsrx::dom::module+0x9d0>
  4588c1:      	cmpq	$0x18, %r15
  4588c5:      	jae	0x458900 <vize_l4::lang::tsrx::dom::module+0x9d0>
  4588c7:      	orb	$-0x40, %r15b
  4588cb:      	movb	%r15b, 0x57(%rsp)
  4588d0:      	movl	%r15d, %eax
  4588d3:      	jmp	0x458900 <vize_l4::lang::tsrx::dom::module+0x9d0>
  4588d5:      	jne	0x45aba5 <vize_l4::lang::tsrx::dom::module+0x2c75>
  4588db:      	movq	%r15, 0x48(%rsp)
  4588e0:      	movabsq	$-0x2700000000000000, %rax # imm = 0xD900000000000000
  4588ea:      	movq	%rax, 0x50(%rsp)
  4588ef:      	movb	$-0x27, %al
  4588f1:      	nopw	%cs:(%rax,%rax)
  458900:      	movq	0x48(%rsp), %rcx
  458905:      	movzbl	%al, %edx
  458908:      	leaq	-0xc0(%rdx), %r15
  45890f:      	cmpq	$0x18, %r15
  458913:      	movl	$0x18, %esi
  458918:      	cmovaeq	%rsi, %r15
  45891c:      	cmpb	$-0x28, %dl
  45891f:      	cmovaeq	%rcx, %r15
  458923:      	cmpb	$-0x27, %dl
  458926:      	je	0x45893e <vize_l4::lang::tsrx::dom::module+0xa0e>
  458928:      	movl	$0x18, %ecx
  45892d:      	cmpb	$-0x28, %al
  45892f:      	je	0x458e2a <vize_l4::lang::tsrx::dom::module+0xefa>
  458935:      	leaq	0xa(%r15), %rdx
  458939:      	cmpq	%rcx, %rdx
  45893c:      	jbe	0x45895a <vize_l4::lang::tsrx::dom::module+0xa2a>
  45893e:      	movl	$0xa, %esi
  458943:      	leaq	0x40(%rsp), %rdi
  458948:      	callq	0x453c00 <<compact_str::repr::Repr>::reserve>
  45894d:      	testb	%al, %al
  45894f:      	jne	0x45a382 <vize_l4::lang::tsrx::dom::module+0x2452>
  458955:      	movzbl	0x57(%rsp), %eax
  45895a:      	cmpb	$-0x27, %al
  45895c:      	je	0x458dbc <vize_l4::lang::tsrx::dom::module+0xe8c>
  458962:      	leaq	0x40(%rsp), %rcx
  458967:      	cmpb	$-0x28, %al
  458969:      	jne	0x458970 <vize_l4::lang::tsrx::dom::module+0xa40>
  45896b:      	movq	0x40(%rsp), %rcx
  458970:      	movabsq	$0x727574657220200a, %rax # imm = 0x727574657220200A
  45897a:      	movq	%rax, (%rcx,%r15)
  45897e:      	movw	$0x206e, 0x8(%rcx,%r15) # imm = 0x206E
  458986:      	addq	$0xa, %r15
  45898a:      	movzbl	0x57(%rsp), %eax
  45898f:      	cmpl	$0xd8, %eax
  458994:      	je	0x4589c0 <vize_l4::lang::tsrx::dom::module+0xa90>
  458996:      	cmpl	$0xd9, %eax
  45899b:      	jne	0x4589d0 <vize_l4::lang::tsrx::dom::module+0xaa0>
  45899d:      	testq	%r15, %r15
  4589a0:      	je	0x4589ea <vize_l4::lang::tsrx::dom::module+0xaba>
  4589a2:      	movq	0x40(%rsp), %rax
  4589a7:      	movq	0x48(%rsp), %rsi
  4589ac:      	cmpq	%rsi, %r15
  4589af:      	jae	0x4589e4 <vize_l4::lang::tsrx::dom::module+0xab4>
  4589b1:      	cmpb	$-0x40, (%rax,%r15)
  4589b6:      	jge	0x4589ea <vize_l4::lang::tsrx::dom::module+0xaba>
  4589b8:      	jmp	0x45aba0 <vize_l4::lang::tsrx::dom::module+0x2c70>
  4589bd:      	nopl	(%rax)
  4589c0:      	movq	%r15, 0x48(%rsp)
  4589c5:      	movb	$-0x28, %al
  4589c7:      	jmp	0x458a00 <vize_l4::lang::tsrx::dom::module+0xad0>
  4589c9:      	nopl	(%rax)
  4589d0:      	cmpq	$0x18, %r15
  4589d4:      	jae	0x458a00 <vize_l4::lang::tsrx::dom::module+0xad0>
  4589d6:      	orb	$-0x40, %r15b
  4589da:      	movb	%r15b, 0x57(%rsp)
  4589df:      	movl	%r15d, %eax
  4589e2:      	jmp	0x458a00 <vize_l4::lang::tsrx::dom::module+0xad0>
  4589e4:      	jne	0x45aba0 <vize_l4::lang::tsrx::dom::module+0x2c70>
  4589ea:      	movq	%r15, 0x48(%rsp)
  4589ef:      	movabsq	$-0x2700000000000000, %rax # imm = 0xD900000000000000
  4589f9:      	movq	%rax, 0x50(%rsp)
  4589fe:      	movb	$-0x27, %al
  458a00:      	movq	0x118(%rsp), %rcx
  458a08:      	cmpq	%rcx, %rbp
  458a0b:      	jb	0x458b40 <vize_l4::lang::tsrx::dom::module+0xc10>
  458a11:      	cmpq	%r14, %rbp
  458a14:      	ja	0x458b40 <vize_l4::lang::tsrx::dom::module+0xc10>
  458a1a:      	cmpq	%r14, %rcx
  458a1d:      	je	0x458a40 <vize_l4::lang::tsrx::dom::module+0xb10>
  458a1f:      	testq	%rcx, %rcx
  458a22:      	je	0x458a2f <vize_l4::lang::tsrx::dom::module+0xaff>
  458a24:      	cmpb	$-0x41, (%r12,%rcx)
  458a29:      	jle	0x458b40 <vize_l4::lang::tsrx::dom::module+0xc10>
  458a2f:      	cmpq	%r14, %rbp
  458a32:      	je	0x458a40 <vize_l4::lang::tsrx::dom::module+0xb10>
  458a34:      	cmpb	$-0x40, (%r12,%rbp)
  458a39:      	jl	0x458b40 <vize_l4::lang::tsrx::dom::module+0xc10>
  458a3f:      	nop
  458a40:      	subq	%rcx, %rbp
  458a43:      	je	0x458b40 <vize_l4::lang::tsrx::dom::module+0xc10>
  458a49:      	movq	0x48(%rsp), %rcx
  458a4e:      	movzbl	%al, %r15d
  458a52:      	addq	$-0xc0, %r15
  458a59:      	cmpq	$0x18, %r15
  458a5d:      	jb	0x458a65 <vize_l4::lang::tsrx::dom::module+0xb35>
  458a5f:      	movl	$0x18, %r15d
  458a65:      	cmpb	$-0x28, %al
  458a67:      	cmovaeq	%rcx, %r15
  458a6b:      	cmpb	$-0x27, %al
  458a6d:      	je	0x458a85 <vize_l4::lang::tsrx::dom::module+0xb55>
  458a6f:      	movl	$0x18, %ecx
  458a74:      	cmpb	$-0x28, %al
  458a76:      	je	0x458eb7 <vize_l4::lang::tsrx::dom::module+0xf87>
  458a7c:      	leaq	(%r15,%rbp), %rdx
  458a80:      	cmpq	%rcx, %rdx
  458a83:      	jbe	0x458a9f <vize_l4::lang::tsrx::dom::module+0xb6f>
  458a85:      	leaq	0x40(%rsp), %rdi
  458a8a:      	movq	%rbp, %rsi
  458a8d:      	callq	0x453c00 <<compact_str::repr::Repr>::reserve>
  458a92:      	testb	%al, %al
  458a94:      	jne	0x45a382 <vize_l4::lang::tsrx::dom::module+0x2452>
  458a9a:      	movzbl	0x57(%rsp), %eax
  458a9f:      	cmpb	$-0x27, %al
  458aa1:      	je	0x458e80 <vize_l4::lang::tsrx::dom::module+0xf50>
  458aa7:      	leaq	0x40(%rsp), %rdi
  458aac:      	cmpb	$-0x28, %al
  458aae:      	jne	0x458ab5 <vize_l4::lang::tsrx::dom::module+0xb85>
  458ab0:      	movq	0x40(%rsp), %rdi
  458ab5:      	addq	0x118(%rsp), %r12
  458abd:      	addq	%r15, %rdi
  458ac0:      	movq	%r12, %rsi
  458ac3:      	movq	%rbp, %rdx
  458ac6:      	callq	*0xab8ec(%rip)          # 0x5043b8 <writev+0x5043b8>
  458acc:      	addq	%rbp, %r15
  458acf:      	movzbl	0x57(%rsp), %eax
  458ad4:      	cmpl	$0xd8, %eax
  458ad9:      	je	0x458b02 <vize_l4::lang::tsrx::dom::module+0xbd2>
  458adb:      	cmpl	$0xd9, %eax
  458ae0:      	jne	0x458b0b <vize_l4::lang::tsrx::dom::module+0xbdb>
  458ae2:      	testq	%r15, %r15
  458ae5:      	je	0x458b25 <vize_l4::lang::tsrx::dom::module+0xbf5>
  458ae7:      	movq	0x40(%rsp), %rax
  458aec:      	movq	0x48(%rsp), %rsi
  458af1:      	cmpq	%rsi, %r15
  458af4:      	jae	0x458b1f <vize_l4::lang::tsrx::dom::module+0xbef>
  458af6:      	cmpb	$-0x40, (%rax,%r15)
  458afb:      	jge	0x458b25 <vize_l4::lang::tsrx::dom::module+0xbf5>
  458afd:      	jmp	0x45aba0 <vize_l4::lang::tsrx::dom::module+0x2c70>
  458b02:      	movq	%r15, 0x48(%rsp)
  458b07:      	movb	$-0x28, %al
  458b09:      	jmp	0x458b40 <vize_l4::lang::tsrx::dom::module+0xc10>
  458b0b:      	cmpq	$0x18, %r15
  458b0f:      	jae	0x458b40 <vize_l4::lang::tsrx::dom::module+0xc10>
  458b11:      	orb	$-0x40, %r15b
  458b15:      	movb	%r15b, 0x57(%rsp)
  458b1a:      	movl	%r15d, %eax
  458b1d:      	jmp	0x458b40 <vize_l4::lang::tsrx::dom::module+0xc10>
  458b1f:      	jne	0x45aba0 <vize_l4::lang::tsrx::dom::module+0x2c70>
  458b25:      	movq	%r15, 0x48(%rsp)
  458b2a:      	movabsq	$-0x2700000000000000, %rax # imm = 0xD900000000000000
  458b34:      	movq	%rax, 0x50(%rsp)
  458b39:      	movb	$-0x27, %al
  458b3b:      	nopl	(%rax,%rax)
  458b40:      	movq	0x48(%rsp), %rcx
  458b45:      	movzbl	%al, %r15d
  458b49:      	addq	$-0xc0, %r15
  458b50:      	cmpq	$0x18, %r15
  458b54:      	jb	0x458b5c <vize_l4::lang::tsrx::dom::module+0xc2c>
  458b56:      	movl	$0x18, %r15d
  458b5c:      	cmpb	$-0x28, %al
  458b5e:      	cmovaeq	%rcx, %r15
  458b62:      	cmpb	$-0x27, %al
  458b64:      	je	0x458b7c <vize_l4::lang::tsrx::dom::module+0xc4c>
  458b66:      	cmpb	$-0x28, %al
  458b68:      	je	0x458e55 <vize_l4::lang::tsrx::dom::module+0xf25>
  458b6e:      	movl	$0x18, %ecx
  458b73:      	leaq	0x2(%r15), %rdx
  458b77:      	cmpq	%rcx, %rdx
  458b7a:      	jbe	0x458b98 <vize_l4::lang::tsrx::dom::module+0xc68>
  458b7c:      	movl	$0x2, %esi
  458b81:      	leaq	0x40(%rsp), %rdi
  458b86:      	callq	0x453c00 <<compact_str::repr::Repr>::reserve>
  458b8b:      	testb	%al, %al
  458b8d:      	jne	0x45a382 <vize_l4::lang::tsrx::dom::module+0x2452>
  458b93:      	movzbl	0x57(%rsp), %eax
  458b98:      	cmpb	$-0x27, %al
  458b9a:      	je	0x458dde <vize_l4::lang::tsrx::dom::module+0xeae>
  458ba0:      	leaq	0x40(%rsp), %rcx
  458ba5:      	cmpb	$-0x28, %al
  458ba7:      	jne	0x458bae <vize_l4::lang::tsrx::dom::module+0xc7e>
  458ba9:      	movq	0x40(%rsp), %rcx
  458bae:      	movw	$0x7d0a, (%rcx,%r15)    # imm = 0x7D0A
  458bb5:      	addq	$0x2, %r15
  458bb9:      	movzbl	0x57(%rsp), %eax
  458bbe:      	cmpl	$0xd8, %eax
  458bc3:      	movq	0x110(%rsp), %rbp
  458bcb:      	movq	0xa0(%rsp), %r13
  458bd3:      	movq	0x8(%rsp), %r12
  458bd8:      	je	0x458c10 <vize_l4::lang::tsrx::dom::module+0xce0>
  458bda:      	cmpl	$0xd9, %eax
  458bdf:      	jne	0x458c20 <vize_l4::lang::tsrx::dom::module+0xcf0>
  458be1:      	testq	%r15, %r15
  458be4:      	je	0x458c37 <vize_l4::lang::tsrx::dom::module+0xd07>
  458be6:      	movq	0x40(%rsp), %rax
  458beb:      	movq	0x48(%rsp), %rsi
  458bf0:      	cmpq	%rsi, %r15
  458bf3:      	jae	0x458c31 <vize_l4::lang::tsrx::dom::module+0xd01>
  458bf5:      	cmpb	$-0x40, (%rax,%r15)
  458bfa:      	jge	0x458c37 <vize_l4::lang::tsrx::dom::module+0xd07>
  458bfc:      	jmp	0x45aba0 <vize_l4::lang::tsrx::dom::module+0x2c70>
  458c01:      	nopw	%cs:(%rax,%rax)
  458c10:      	movq	%r15, 0x48(%rsp)
  458c15:      	jmp	0x458c4b <vize_l4::lang::tsrx::dom::module+0xd1b>
  458c17:      	nopw	(%rax,%rax)
  458c20:      	cmpq	$0x18, %r15
  458c24:      	jae	0x458c4b <vize_l4::lang::tsrx::dom::module+0xd1b>
  458c26:      	orb	$-0x40, %r15b
  458c2a:      	movb	%r15b, 0x57(%rsp)
  458c2f:      	jmp	0x458c4b <vize_l4::lang::tsrx::dom::module+0xd1b>
  458c31:      	jne	0x45aba0 <vize_l4::lang::tsrx::dom::module+0x2c70>
  458c37:      	movq	%r15, 0x48(%rsp)
  458c3c:      	movabsq	$-0x2700000000000000, %rax # imm = 0xD900000000000000
  458c46:      	movq	%rax, 0x50(%rsp)
  458c4b:      	movq	0x358(%rsp), %rax
  458c53:      	movq	%rax, 0x2b0(%rsp)
  458c5b:      	movups	0x318(%rsp), %xmm0
  458c63:      	movups	0x328(%rsp), %xmm1
  458c6b:      	movups	0x338(%rsp), %xmm2
  458c73:      	movups	0x348(%rsp), %xmm3
  458c7b:      	movaps	%xmm3, 0x2a0(%rsp)
  458c83:      	movaps	%xmm2, 0x290(%rsp)
  458c8b:      	movaps	%xmm1, 0x280(%rsp)
  458c93:      	movaps	%xmm0, 0x270(%rsp)
  458c9b:      	movq	0x50(%rsp), %rax
  458ca0:      	leaq	0x2b8(%rsp), %rcx
  458ca8:      	movq	%rax, 0x10(%rcx)
  458cac:      	movq	0x40(%rsp), %rax
  458cb1:      	movq	%rax, (%rcx)
  458cb4:      	movq	0x48(%rsp), %rax
  458cb9:      	movq	%rax, 0x8(%rcx)
  458cbd:      	movq	0xc0(%rsp), %r14
  458cc5:      	cmpq	0xb0(%rsp), %r14
  458ccd:      	jne	0x458cdd <vize_l4::lang::tsrx::dom::module+0xdad>
  458ccf:      	leaq	0xb0(%rsp), %rdi
  458cd7:      	callq	*0xae73b(%rip)          # 0x507418 <writev+0x507418>
  458cdd:      	movq	0xb8(%rsp), %rax
  458ce5:      	leaq	(%r14,%r14,2), %rcx
  458ce9:      	shlq	$0x5, %rcx
  458ced:      	movaps	0x2c0(%rsp), %xmm0
  458cf5:      	movups	%xmm0, 0x50(%rax,%rcx)
  458cfa:      	movaps	0x2b0(%rsp), %xmm0
  458d02:      	movups	%xmm0, 0x40(%rax,%rcx)
  458d07:      	movdqa	0x270(%rsp), %xmm0
  458d10:      	movdqa	0x280(%rsp), %xmm1
  458d19:      	movaps	0x290(%rsp), %xmm2
  458d21:      	movaps	0x2a0(%rsp), %xmm3
  458d29:      	movups	%xmm3, 0x30(%rax,%rcx)
  458d2e:      	movups	%xmm2, 0x20(%rax,%rcx)
  458d33:      	movdqu	%xmm1, 0x10(%rax,%rcx)
  458d39:      	movdqu	%xmm0, (%rax,%rcx)
  458d3e:      	incq	%r14
  458d41:      	movq	%r14, 0xc0(%rsp)
  458d49:      	cmpb	$-0x28, 0x3d8(%rsp)
  458d51:      	je	0x458e00 <vize_l4::lang::tsrx::dom::module+0xed0>
  458d57:      	cmpb	$-0x28, %bl
  458d5a:      	je	0x458e17 <vize_l4::lang::tsrx::dom::module+0xee7>
  458d60:      	leaq	0x620(%rsp), %rdi
  458d68:      	callq	0x450190 <core::ptr::drop_glue::<vize_l2::analysis::pass_facts::L2Analyses>>
  458d6d:      	movq	0x30(%rsp), %rbx
  458d72:      	leaq	0x440(%rsp), %rdi
  458d7a:      	callq	0x450030 <core::ptr::drop_glue::<vize_l1_to_l2::lower::Lowered>>
  458d7f:      	addq	$0x120, %rbx            # imm = 0x120
  458d86:      	leaq	0x5d0(%rsp), %rdi
  458d8e:      	callq	0x4504f0 <core::ptr::drop_glue::<vize_l4::targets::dom::artifact::options::BindingTable>>
  458d93:      	addq	$0x120, %r13            # imm = 0x120
  458d9a:      	leaq	0x78(%r12), %rcx
  458d9f:      	movq	%rbx, %rax
  458da2:      	movq	%rbx, %r14
  458da5:      	movq	0x258(%rsp), %rdi
  458dad:      	addq	$-0x78, %rdi
  458db1:      	jne	0x45817d <vize_l4::lang::tsrx::dom::module+0x24d>
  458db7:      	jmp	0x458f74 <vize_l4::lang::tsrx::dom::module+0x1044>
  458dbc:      	leaq	0x40(%rsp), %rdi
  458dc1:      	callq	*0xab739(%rip)          # 0x504500 <writev+0x504500>
  458dc7:      	movzbl	0x57(%rsp), %eax
  458dcc:      	leaq	0x40(%rsp), %rcx
  458dd1:      	cmpb	$-0x28, %al
  458dd3:      	je	0x45896b <vize_l4::lang::tsrx::dom::module+0xa3b>
  458dd9:      	jmp	0x458970 <vize_l4::lang::tsrx::dom::module+0xa40>
  458dde:      	leaq	0x40(%rsp), %rdi
  458de3:      	callq	*0xab717(%rip)          # 0x504500 <writev+0x504500>
  458de9:      	movzbl	0x57(%rsp), %eax
  458dee:      	leaq	0x40(%rsp), %rcx
  458df3:      	cmpb	$-0x28, %al
  458df5:      	je	0x458ba9 <vize_l4::lang::tsrx::dom::module+0xc79>
  458dfb:      	jmp	0x458bae <vize_l4::lang::tsrx::dom::module+0xc7e>
  458e00:      	movq	0x390(%rsp), %rdi
  458e08:      	callq	*0xab59a(%rip)          # 0x5043a8 <writev+0x5043a8>
  458e0e:      	cmpb	$-0x28, %bl
  458e11:      	jne	0x458d60 <vize_l4::lang::tsrx::dom::module+0xe30>
  458e17:      	movq	0x3c8(%rsp), %rdi
  458e1f:      	callq	*0xab583(%rip)          # 0x5043a8 <writev+0x5043a8>
  458e25:      	jmp	0x458d60 <vize_l4::lang::tsrx::dom::module+0xe30>
  458e2a:      	movq	0x50(%rsp), %rax
  458e2f:      	movq	%rax, %rcx
  458e32:      	movabsq	$0xffffffffffffff, %rdx # imm = 0xFFFFFFFFFFFFFF
  458e3c:      	andq	%rdx, %rcx
  458e3f:      	shrq	$0x38, %rax
  458e43:      	leaq	0xa(%r15), %rdx
  458e47:      	cmpq	%rcx, %rdx
  458e4a:      	ja	0x45893e <vize_l4::lang::tsrx::dom::module+0xa0e>
  458e50:      	jmp	0x45895a <vize_l4::lang::tsrx::dom::module+0xa2a>
  458e55:      	movq	0x50(%rsp), %rax
  458e5a:      	movq	%rax, %rcx
  458e5d:      	movabsq	$0xffffffffffffff, %rdx # imm = 0xFFFFFFFFFFFFFF
  458e67:      	andq	%rdx, %rcx
  458e6a:      	shrq	$0x38, %rax
  458e6e:      	leaq	0x2(%r15), %rdx
  458e72:      	cmpq	%rcx, %rdx
  458e75:      	ja	0x458b7c <vize_l4::lang::tsrx::dom::module+0xc4c>
  458e7b:      	jmp	0x458b98 <vize_l4::lang::tsrx::dom::module+0xc68>
  458e80:      	leaq	0x40(%rsp), %rdi
  458e85:      	callq	*0xab675(%rip)          # 0x504500 <writev+0x504500>
  458e8b:      	movzbl	0x57(%rsp), %eax
  458e90:      	leaq	0x40(%rsp), %rdi
  458e95:      	cmpb	$-0x28, %al
  458e97:      	je	0x458ab0 <vize_l4::lang::tsrx::dom::module+0xb80>
  458e9d:      	jmp	0x458ab5 <vize_l4::lang::tsrx::dom::module+0xb85>
  458ea2:      	leaq	0x40(%rsp), %rdi
  458ea7:      	callq	*0xab653(%rip)          # 0x504500 <writev+0x504500>
  458ead:      	movzbl	0x57(%rsp), %eax
  458eb2:      	jmp	0x458859 <vize_l4::lang::tsrx::dom::module+0x929>
  458eb7:      	movq	0x50(%rsp), %rax
  458ebc:      	movq	%rax, %rcx
  458ebf:      	movabsq	$0xffffffffffffff, %rdx # imm = 0xFFFFFFFFFFFFFF
  458ec9:      	andq	%rdx, %rcx
  458ecc:      	shrq	$0x38, %rax
  458ed0:      	leaq	(%r15,%rbp), %rdx
  458ed4:      	cmpq	%rcx, %rdx
  458ed7:      	ja	0x458a85 <vize_l4::lang::tsrx::dom::module+0xb55>
  458edd:      	jmp	0x458a9f <vize_l4::lang::tsrx::dom::module+0xb6f>
  458ee2:      	movq	$0x0, 0xa8(%rsp)
  458eee:      	movq	%rbp, %r14
  458ef1:      	jmp	0x458f8c <vize_l4::lang::tsrx::dom::module+0x105c>
  458ef6:      	movq	%r12, 0xc8(%rsp)
  458efe:      	leaq	0x120(,%r13), %rax
  458f06:      	addq	%rbp, %rax
  458f09:      	movq	%rax, 0xe0(%rsp)
  458f11:      	leaq	0x440(%rsp), %rdi
  458f19:      	movl	$0x2, %esi
  458f1e:      	callq	0x4b6f60 <<vize_l4::lang::tsrx::Failure>::emit>
  458f23:      	movq	0x450(%rsp), %rax
  458f2b:      	movq	0x20(%rsp), %rcx
  458f30:      	movq	%rax, 0x18(%rcx)
  458f34:      	movups	0x440(%rsp), %xmm0
  458f3c:      	movups	%xmm0, 0x8(%rcx)
  458f40:      	movq	$0x1, (%rcx)
  458f47:      	leaq	0x120(%rsp), %rdi
  458f4f:      	callq	0x44fcf0 <core::ptr::drop_glue::<vize_l2::artifact::L2TemplateParts>>
  458f54:      	jmp	0x45942d <vize_l4::lang::tsrx::dom::module+0x14fd>
  458f59:      	movq	%rax, %rbx
  458f5c:      	movq	0x260(%rsp), %r14
  458f64:      	jmp	0x458f74 <vize_l4::lang::tsrx::dom::module+0x1044>
  458f66:      	leaq	0x120(,%r13), %rbx
  458f6e:      	addq	%rbp, %rbx
  458f71:      	movq	%rbx, %r14
  458f74:      	movq	%r12, 0xc8(%rsp)
  458f7c:      	movq	%rbx, 0xe0(%rsp)
  458f84:      	movq	0x260(%rsp), %rsi
  458f8c:      	movq	%rsi, %rax
  458f8f:      	subq	%r14, %rax
  458f92:      	movabsq	$-0x1c71c71c71c71c71, %rcx # imm = 0xE38E38E38E38E38F
  458f9c:      	mulq	%rcx
  458f9f:      	cmpq	%r14, %rsi
  458fa2:      	je	0x458fc8 <vize_l4::lang::tsrx::dom::module+0x1098>
  458fa4:      	shrq	$0x8, %rdx
  458fa8:      	movl	$0x1, %ebx
  458fad:      	subq	%rdx, %rbx
  458fb0:      	movq	%r14, %rdi
  458fb3:      	callq	0x4b3b30 <core::ptr::drop_glue::<vize_l2::lang::tsrx::TsrxRegion> (.llvm.4686039044667175906)>
  458fb8:      	addq	$0x120, %r14            # imm = 0x120
  458fbf:      	incq	%rbx
  458fc2:      	cmpq	$0x1, %rbx
  458fc6:      	jne	0x458fb0 <vize_l4::lang::tsrx::dom::module+0x1080>
  458fc8:      	movq	(%rsp), %rax
  458fcc:      	leaq	0x18(%rax), %rbx
  458fd0:      	cmpq	$0x0, 0x108(%rsp)
  458fd9:      	je	0x458fe4 <vize_l4::lang::tsrx::dom::module+0x10b4>
  458fdb:      	movq	%rbp, %rdi
  458fde:      	callq	*0xab3c4(%rip)          # 0x5043a8 <writev+0x5043a8>
  458fe4:      	leaq	0x270(%rsp), %rdi
  458fec:      	movq	%rbx, %rsi
  458fef:      	callq	0x4d3840 <<vize_l4::lang::tsrx::names::Names>::of_program>
  458ff4:      	movq	0xb8(%rsp), %rax
  458ffc:      	movq	0xc0(%rsp), %rcx
  459004:      	leaq	(%rcx,%rcx,2), %rcx
  459008:      	shlq	$0x5, %rcx
  45900c:      	addq	%rax, %rcx
  45900f:      	movq	$0x0, 0x440(%rsp)
  45901b:      	movq	$0x0, 0x460(%rsp)
  459027:      	movq	%rax, 0x480(%rsp)
  45902f:      	movq	%rcx, 0x488(%rsp)
  459037:      	leaq	0x270(%rsp), %rdi
  45903f:      	leaq	0x440(%rsp), %rsi
  459047:      	callq	0x475a30 <<alloc::vec::Vec<&str>>::extend_desugared::<core::iter::adapters::flatten::FlatMap<core::slice::iter::Iter<(vize_l4::lang::tsrx::names::Names, compact_str::CompactString)>, alloc::vec::Vec<&str>, vize_l4::lang::tsrx::dom::module::{closure#3}>>>
  45904c:      	movq	0x280(%rsp), %rdx
  459054:      	testq	%rdx, %rdx
  459057:      	je	0x459232 <vize_l4::lang::tsrx::dom::module+0x1302>
  45905d:      	movq	0x278(%rsp), %r12
  459065:      	shlq	$0x4, %rdx
  459069:      	addq	%r12, %rdx
  45906c:      	leaq	-0x3d0c13(%rip), %rbp   # 0x88460 <anon.927d0ebd0d268b60148ab5cbcc890fcf.139.llvm.6350790402596999557+0xe6>
  459073:      	leaq	-0x3d0a8a(%rip), %r13   # 0x885f0 <anon.927d0ebd0d268b60148ab5cbcc890fcf.139.llvm.6350790402596999557+0x276>
  45907a:      	movq	%rdx, 0x8(%rsp)
  45907f:      	jmp	0x45909e <vize_l4::lang::tsrx::dom::module+0x116e>
  459081:      	nopw	%cs:(%rax,%rax)
  459090:      	movq	0x8(%rsp), %rdx
  459095:      	cmpq	%rdx, %r12
  459098:      	je	0x459232 <vize_l4::lang::tsrx::dom::module+0x1302>
  45909e:      	movq	(%r12), %rbx
  4590a2:      	movq	0x8(%r12), %r14
  4590a7:      	leaq	-0x4(%r14), %rax
  4590ab:      	cmpq	$0xc, %rax
  4590af:      	ja	0x459140 <vize_l4::lang::tsrx::dom::module+0x1210>
  4590b5:      	leaq	-0x3d136c(%rip), %rcx   # 0x87d50 <anon.41ae671dfb6753abe64938569cb21b0d.96.llvm.14327295078151422005+0x126>
  4590bc:      	movslq	(%rcx,%rax,4), %rax
  4590c0:      	addq	%rcx, %rax
  4590c3:      	jmpq	*%rax
  4590c5:      	cmpl	$0x7874635f, (%rbx)     # imm = 0x7874635F
  4590cb:      	jne	0x459140 <vize_l4::lang::tsrx::dom::module+0x1210>
  4590cd:      	jmp	0x4591da <vize_l4::lang::tsrx::dom::module+0x12aa>
  4590d2:      	movl	(%rbx), %eax
  4590d4:      	movl	$0x72705f5f, %ecx       # imm = 0x72705F5F
  4590d9:      	xorl	%ecx, %eax
  4590db:      	movl	0x3(%rbx), %ecx
  4590de:      	movl	$0x73706f72, %esi       # imm = 0x73706F72
  4590e3:      	xorl	%esi, %ecx
  4590e5:      	jmp	0x4590fa <vize_l4::lang::tsrx::dom::module+0x11ca>
  4590e7:      	movl	(%rbx), %eax
  4590e9:      	movl	$0x6361635f, %ecx       # imm = 0x6361635F
  4590ee:      	xorl	%ecx, %eax
  4590f0:      	movzwl	0x4(%rbx), %ecx
  4590f4:      	xorl	$0x6568, %ecx           # imm = 0x6568
  4590fa:      	orl	%eax, %ecx
  4590fc:      	jne	0x459140 <vize_l4::lang::tsrx::dom::module+0x1210>
  4590fe:      	jmp	0x4591da <vize_l4::lang::tsrx::dom::module+0x12aa>
  459103:      	movq	(%rbx), %rax
  459106:      	movabsq	$0x727474416573755f, %rcx # imm = 0x727474416573755F
  459110:      	xorq	%rcx, %rax
  459113:      	movzbl	0x8(%rbx), %ecx
  459117:      	xorq	$0x73, %rcx
  45911b:      	orq	%rax, %rcx
  45911e:      	jne	0x459140 <vize_l4::lang::tsrx::dom::module+0x1210>
  459120:      	jmp	0x4591da <vize_l4::lang::tsrx::dom::module+0x12aa>
  459125:      	movdqu	(%rbx), %xmm0
  459129:      	pcmpeqb	-0x413f71(%rip), %xmm0  # 0x451c0 <anon.9a330cb8206a3cec4353b773824e95af.2156.llvm.17480274659317609317+0x20>
  459131:      	pmovmskb	%xmm0, %eax
  459135:      	cmpl	$0xffff, %eax           # imm = 0xFFFF
  45913a:      	je	0x4591da <vize_l4::lang::tsrx::dom::module+0x12aa>
  459140:      	addq	$0x10, %r12
  459144:      	movups	-0x3d116f(%rip), %xmm0  # 0x87fdc <anon.41ae671dfb6753abe64938569cb21b0d.96.llvm.14327295078151422005+0x3b2>
  45914b:      	leaq	0x450(%rsp), %rax
  459153:      	movups	%xmm0, 0x1c(%rax)
  459157:      	movups	-0x3d118e(%rip), %xmm0  # 0x87fd0 <anon.41ae671dfb6753abe64938569cb21b0d.96.llvm.14327295078151422005+0x3a6>
  45915e:      	movups	%xmm0, 0x10(%rax)
  459162:      	movdqu	-0x3d11aa(%rip), %xmm0  # 0x87fc0 <anon.41ae671dfb6753abe64938569cb21b0d.96.llvm.14327295078151422005+0x396>
  45916a:      	movdqu	%xmm0, (%rax)
  45916e:      	movq	0xa8(%rsp), %rax
  459176:      	movq	%rax, 0x480(%rsp)
  45917e:      	xorl	%r15d, %r15d
  459181:      	jmp	0x45919d <vize_l4::lang::tsrx::dom::module+0x126d>
  459183:      	nopw	%cs:(%rax,%rax)
  459190:      	incq	%r15
  459193:      	cmpq	$0x2c, %r15
  459197:      	je	0x459090 <vize_l4::lang::tsrx::dom::module+0x1160>
  45919d:      	movzbl	0x450(%rsp,%r15), %eax
  4591a6:      	movq	0xa8(%rsp), %rcx
  4591ae:      	testq	%rcx, (%rbp,%rax,8)
  4591b3:      	je	0x459190 <vize_l4::lang::tsrx::dom::module+0x1260>
  4591b5:      	movzbl	(%rax,%r13), %ecx
  4591ba:      	cmpq	%rcx, %r14
  4591bd:      	jne	0x459190 <vize_l4::lang::tsrx::dom::module+0x1260>
  4591bf:      	leaq	0xa94b2(%rip), %rcx     # 0x502678 <anon.41ae671dfb6753abe64938569cb21b0d.69.llvm.14327295078151422005+0x3d8>
  4591c6:      	movq	(%rcx,%rax,8), %rdi
  4591ca:      	movq	%rbx, %rsi
  4591cd:      	movq	%r14, %rdx
  4591d0:      	callq	*0xab472(%rip)          # 0x504648 <writev+0x504648>
  4591d6:      	testl	%eax, %eax
  4591d8:      	jne	0x459190 <vize_l4::lang::tsrx::dom::module+0x1260>
  4591da:      	leaq	0x440(%rsp), %rdi
  4591e2:      	movl	$0x9, %esi
  4591e7:      	xorl	%edx, %edx
  4591e9:      	xorl	%ecx, %ecx
  4591eb:      	callq	0x4b6f60 <<vize_l4::lang::tsrx::Failure>::emit>
  4591f0:      	movq	0x450(%rsp), %rax
  4591f8:      	movq	0x20(%rsp), %rcx
  4591fd:      	movq	%rax, 0x18(%rcx)
  459201:      	movdqu	0x440(%rsp), %xmm0
  45920a:      	movdqu	%xmm0, 0x8(%rcx)
  45920f:      	movq	$0x1, (%rcx)
  459216:      	cmpq	$0x0, 0x270(%rsp)
  45921f:      	je	0x4594a0 <vize_l4::lang::tsrx::dom::module+0x1570>
  459225:      	movq	0x278(%rsp), %rdi
  45922d:      	jmp	0x45949a <vize_l4::lang::tsrx::dom::module+0x156a>
  459232:      	movq	0x10(%rsp), %r9
  459237:      	leaq	(%r9,%r9), %rdi
  45923b:      	cmpq	$0x19, %rdi
  45923f:      	jae	0x45a3d4 <vize_l4::lang::tsrx::dom::module+0x24a4>
  459245:      	movabsq	$-0x4000000000000000, %r8 # imm = 0xC000000000000000
  45924f:      	xorl	%eax, %eax
  459251:      	movq	%rax, 0x120(%rsp)
  459259:      	movq	$0x0, 0x128(%rsp)
  459265:      	movq	%r8, 0x130(%rsp)
  45926d:      	movq	(%rsp), %rsi
  459271:      	movl	0x78(%rsi), %eax
  459274:      	testq	%rax, %rax
  459277:      	leaq	0x120(%rsp), %r12
  45927f:      	je	0x45929d <vize_l4::lang::tsrx::dom::module+0x136d>
  459281:      	movq	0x70(%rsi), %rcx
  459285:      	leaq	(%rax,%rax,4), %rax
  459289:      	shlq	$0x4, %rax
  45928d:      	addq	%rcx, %rax
  459290:      	addq	$-0x4c, %rax
  459294:      	movl	(%rax), %eax
  459296:      	testq	%rax, %rax
  459299:      	jne	0x4592af <vize_l4::lang::tsrx::dom::module+0x137f>
  45929b:      	jmp	0x4592d5 <vize_l4::lang::tsrx::dom::module+0x13a5>
  45929d:      	cmpq	$0x0, 0x60(%rsi)
  4592a2:      	je	0x4592d5 <vize_l4::lang::tsrx::dom::module+0x13a5>
  4592a4:      	leaq	0x54(%rsi), %rax
  4592a8:      	movl	(%rax), %eax
  4592aa:      	testq	%rax, %rax
  4592ad:      	je	0x4592d5 <vize_l4::lang::tsrx::dom::module+0x13a5>
  4592af:      	movq	0x28(%rsi), %rdi
  4592b3:      	movq	0x30(%rsi), %r13
  4592b7:      	movq	%r13, %rcx
  4592ba:      	subq	%rax, %rcx
  4592bd:      	movq	%r8, 0x8(%rsp)
  4592c2:      	jbe	0x4595b9 <vize_l4::lang::tsrx::dom::module+0x1689>
  4592c8:      	cmpb	$-0x40, (%rdi,%rax)
  4592cc:      	setge	%sil
  4592d0:      	jmp	0x4595bd <vize_l4::lang::tsrx::dom::module+0x168d>
  4592d5:      	xorl	%r13d, %r13d
  4592d8:      	jmp	0x459823 <vize_l4::lang::tsrx::dom::module+0x18f3>
  4592dd:      	movq	%r15, 0xc8(%rsp)
  4592e5:      	leaq	0x120(,%r13), %rax
  4592ed:      	addq	%rbp, %rax
  4592f0:      	movq	%rax, 0xe0(%rsp)
  4592f8:      	movq	-0x30(%r15), %rax
  4592fc:      	movl	0x10(%rax), %edx
  4592ff:      	movl	0x14(%rax), %ecx
  459302:      	leaq	0x5b8(%rsp), %rdi
  45930a:      	movl	$0xa, %esi
  45930f:      	callq	0x4b6f60 <<vize_l4::lang::tsrx::Failure>::emit>
  459314:      	movq	0x5c8(%rsp), %rax
  45931c:      	movdqu	0x5b8(%rsp), %xmm0
  459325:      	movdqa	%xmm0, 0x3e0(%rsp)
  45932e:      	movq	%rax, 0x3f0(%rsp)
  459336:      	movq	0x20(%rsp), %rcx
  45933b:      	movq	%rax, 0x18(%rcx)
  45933f:      	movdqu	%xmm0, 0x8(%rcx)
  459344:      	movq	$0x1, (%rcx)
  45934b:      	jmp	0x4593bb <vize_l4::lang::tsrx::dom::module+0x148b>
  45934d:      	movq	%r15, 0xc8(%rsp)
  459355:      	leaq	0x120(,%r13), %rax
  45935d:      	addq	%rbp, %rax
  459360:      	movq	%rax, 0xe0(%rsp)
  459368:      	movq	-0x30(%r15), %rax
  45936c:      	movl	0x10(%rax), %edx
  45936f:      	movl	0x14(%rax), %ecx
  459372:      	leaq	0x270(%rsp), %rdi
  45937a:      	movl	$0xa, %esi
  45937f:      	callq	0x4b6f60 <<vize_l4::lang::tsrx::Failure>::emit>
  459384:      	movq	0x280(%rsp), %rax
  45938c:      	movq	0x20(%rsp), %rcx
  459391:      	movq	%rax, 0x18(%rcx)
  459395:      	movups	0x270(%rsp), %xmm0
  45939d:      	movups	%xmm0, 0x8(%rcx)
  4593a1:      	movq	$0x1, (%rcx)
  4593a8:      	cmpb	$-0x28, %r12b
  4593ac:      	je	0x45a8f3 <vize_l4::lang::tsrx::dom::module+0x29c3>
  4593b2:      	cmpb	$-0x28, %bl
  4593b5:      	je	0x45a90a <vize_l4::lang::tsrx::dom::module+0x29da>
  4593bb:      	leaq	0x620(%rsp), %rdi
  4593c3:      	callq	0x450190 <core::ptr::drop_glue::<vize_l2::analysis::pass_facts::L2Analyses>>
  4593c8:      	leaq	0x440(%rsp), %rdi
  4593d0:      	callq	0x450030 <core::ptr::drop_glue::<vize_l1_to_l2::lower::Lowered>>
  4593d5:      	leaq	0x5d0(%rsp), %rdi
  4593dd:      	callq	0x4504f0 <core::ptr::drop_glue::<vize_l4::targets::dom::artifact::options::BindingTable>>
  4593e2:      	cmpq	$0x0, 0x318(%rsp)
  4593eb:      	je	0x4593fb <vize_l4::lang::tsrx::dom::module+0x14cb>
  4593ed:      	movq	0x320(%rsp), %rdi
  4593f5:      	callq	*0xaafad(%rip)          # 0x5043a8 <writev+0x5043a8>
  4593fb:      	cmpq	$0x0, 0x330(%rsp)
  459404:      	je	0x459414 <vize_l4::lang::tsrx::dom::module+0x14e4>
  459406:      	movq	0x338(%rsp), %rdi
  45940e:      	callq	*0xaaf94(%rip)          # 0x5043a8 <writev+0x5043a8>
  459414:      	cmpq	$0x0, 0x348(%rsp)
  45941d:      	je	0x45942d <vize_l4::lang::tsrx::dom::module+0x14fd>
  45941f:      	movq	0x350(%rsp), %rdi
  459427:      	callq	*0xaaf7b(%rip)          # 0x5043a8 <writev+0x5043a8>
  45942d:      	movq	0x268(%rsp), %rax
  459435:      	addq	$-0x120, %rax           # imm = 0xFEE0
  45943b:      	cmpq	%r13, %rax
  45943e:      	je	0x45948c <vize_l4::lang::tsrx::dom::module+0x155c>
  459440:      	addq	$-0x120, %r14           # imm = 0xFEE0
  459447:      	leaq	0x240(,%r13), %r15
  45944f:      	addq	%rbp, %r15
  459452:      	movabsq	$-0x1c71c71c71c71c71, %rcx # imm = 0xE38E38E38E38E38F
  45945c:      	movq	%r14, %rax
  45945f:      	mulq	%rcx
  459462:      	shrq	$0x8, %rdx
  459466:      	movl	$0x1, %ebx
  45946b:      	subq	%rdx, %rbx
  45946e:      	nop
  459470:      	leaq	-0x120(%r15), %rdi
  459477:      	callq	0x4b3b30 <core::ptr::drop_glue::<vize_l2::lang::tsrx::TsrxRegion> (.llvm.4686039044667175906)>
  45947c:      	incq	%rbx
  45947f:      	addq	$0x120, %r15            # imm = 0x120
  459486:      	cmpq	$0x1, %rbx
  45948a:      	jne	0x459470 <vize_l4::lang::tsrx::dom::module+0x1540>
  45948c:      	cmpq	$0x0, 0x108(%rsp)
  459495:      	je	0x4594a0 <vize_l4::lang::tsrx::dom::module+0x1570>
  459497:      	movq	%rbp, %rdi
  45949a:      	callq	*0xaaf08(%rip)          # 0x5043a8 <writev+0x5043a8>
  4594a0:      	movq	0xc0(%rsp), %rbx
  4594a8:      	testq	%rbx, %rbx
  4594ab:      	je	0x45950b <vize_l4::lang::tsrx::dom::module+0x15db>
  4594ad:      	movq	0xb8(%rsp), %r14
  4594b5:      	movq	0xaaeec(%rip), %r15     # 0x5043a8 <writev+0x5043a8>
  4594bc:      	nopl	(%rax)
  4594c0:      	cmpq	$0x0, (%r14)
  4594c4:      	je	0x4594cd <vize_l4::lang::tsrx::dom::module+0x159d>
  4594c6:      	movq	0x8(%r14), %rdi
  4594ca:      	callq	*%r15
  4594cd:      	cmpq	$0x0, 0x18(%r14)
  4594d2:      	je	0x4594db <vize_l4::lang::tsrx::dom::module+0x15ab>
  4594d4:      	movq	0x20(%r14), %rdi
  4594d8:      	callq	*%r15
  4594db:      	cmpq	$0x0, 0x30(%r14)
  4594e0:      	je	0x4594e9 <vize_l4::lang::tsrx::dom::module+0x15b9>
  4594e2:      	movq	0x38(%r14), %rdi
  4594e6:      	callq	*%r15
  4594e9:      	cmpb	$-0x28, 0x5f(%r14)
  4594ee:      	je	0x4594fb <vize_l4::lang::tsrx::dom::module+0x15cb>
  4594f0:      	addq	$0x60, %r14
  4594f4:      	decq	%rbx
  4594f7:      	jne	0x4594c0 <vize_l4::lang::tsrx::dom::module+0x1590>
  4594f9:      	jmp	0x45950b <vize_l4::lang::tsrx::dom::module+0x15db>
  4594fb:      	movq	0x48(%r14), %rdi
  4594ff:      	callq	*%r15
  459502:      	addq	$0x60, %r14
  459506:      	decq	%rbx
  459509:      	jne	0x4594c0 <vize_l4::lang::tsrx::dom::module+0x1590>
  45950b:      	cmpq	$0x0, 0xb0(%rsp)
  459514:      	je	0x459524 <vize_l4::lang::tsrx::dom::module+0x15f4>
  459516:      	movq	0xb8(%rsp), %rdi
  45951e:      	callq	*0xaae84(%rip)          # 0x5043a8 <writev+0x5043a8>
  459524:      	movq	0x248(%rsp), %rbx
  45952c:      	movq	0x250(%rsp), %r14
  459534:      	testq	%r14, %r14
  459537:      	je	0x4595a5 <vize_l4::lang::tsrx::dom::module+0x1675>
  459539:      	movabsq	$-0x7fffffffffffffff, %r15 # imm = 0x8000000000000001
  459543:      	decq	%r15
  459546:      	movl	$0x1, %r12d
  45954c:      	movq	0xaae55(%rip), %r13     # 0x5043a8 <writev+0x5043a8>
  459553:      	movq	%rbx, %rbp
  459556:      	jmp	0x45957d <vize_l4::lang::tsrx::dom::module+0x164d>
  459558:      	nopl	(%rax,%rax)
  459560:      	movl	$0x10, %ecx
  459565:      	cmpq	$0x0, 0x8(%rbp)
  45956a:      	je	0x459574 <vize_l4::lang::tsrx::dom::module+0x1644>
  45956c:      	movq	(%rbp,%rcx), %rdi
  459571:      	callq	*%r13
  459574:      	addq	$0x78, %rbp
  459578:      	decq	%r14
  45957b:      	je	0x4595a5 <vize_l4::lang::tsrx::dom::module+0x1675>
  45957d:      	movq	(%rbp), %rax
  459581:      	movq	%rax, %rcx
  459584:      	xorq	%r15, %rcx
  459587:      	testq	%rax, %rax
  45958a:      	cmovnsq	%r12, %rcx
  45958e:      	testq	%rcx, %rcx
  459591:      	je	0x459574 <vize_l4::lang::tsrx::dom::module+0x1644>
  459593:      	cmpq	$0x1, %rcx
  459597:      	jne	0x459560 <vize_l4::lang::tsrx::dom::module+0x1630>
  459599:      	movl	$0x8, %ecx
  45959e:      	testq	%rax, %rax
  4595a1:      	jne	0x45956c <vize_l4::lang::tsrx::dom::module+0x163c>
  4595a3:      	jmp	0x459574 <vize_l4::lang::tsrx::dom::module+0x1644>
  4595a5:      	cmpq	$0x0, 0x240(%rsp)
  4595ae:      	je	0x45ab1b <vize_l4::lang::tsrx::dom::module+0x2beb>
  4595b4:      	jmp	0x45ab12 <vize_l4::lang::tsrx::dom::module+0x2be2>
  4595b9:      	sete	%sil
  4595bd:      	movq	%rax, 0x30(%rsp)
  4595c2:      	addq	%rax, %rdi
  4595c5:      	xorl	%r11d, %r11d
  4595c8:      	testb	%sil, %sil
  4595cb:      	movl	$0x1, %esi
  4595d0:      	cmovneq	%rdi, %rsi
  4595d4:      	cmoveq	%r11, %rcx
  4595d8:      	movabsq	$-0x7f7f7f7f7f7f7f80, %r8 # imm = 0x8080808080808080
  4595e2:      	movabsq	$0xa0a0a0a0a0a0a0a, %r9 # imm = 0xA0A0A0A0A0A0A0A
  4595ec:      	movabsq	$0x101010101010100, %rdx # imm = 0x101010101010100
  4595f6:      	movq	%rcx, %rbx
  4595f9:      	subq	%r11, %rbx
  4595fc:      	leaq	(%rsi,%r11), %r14
  459600:      	cmpq	$0xf, %rbx
  459604:      	ja	0x459638 <vize_l4::lang::tsrx::dom::module+0x1708>
  459606:      	cmpq	%r11, %rcx
  459609:      	je	0x4597f2 <vize_l4::lang::tsrx::dom::module+0x18c2>
  45960f:      	xorl	%r15d, %r15d
  459612:      	nopw	%cs:(%rax,%rax)
  459620:      	cmpb	$0xa, (%r14,%r15)
  459625:      	je	0x4596ec <vize_l4::lang::tsrx::dom::module+0x17bc>
  45962b:      	incq	%r15
  45962e:      	cmpq	%r15, %rbx
  459631:      	jne	0x459620 <vize_l4::lang::tsrx::dom::module+0x16f0>
  459633:      	jmp	0x4597f2 <vize_l4::lang::tsrx::dom::module+0x18c2>
  459638:      	leaq	0x7(%r14), %r12
  45963c:      	andq	$-0x8, %r12
  459640:      	subq	%r14, %r12
  459643:      	jne	0x45969b <vize_l4::lang::tsrx::dom::module+0x176b>
  459645:      	leaq	-0x10(%rbx), %r15
  459649:      	xorl	%r12d, %r12d
  45964c:      	leaq	0x8(%rsi), %rax
  459650:      	leaq	(%rax,%r11), %rbp
  459654:      	nopw	%cs:(%rax,%rax)
  459660:      	movq	-0x8(%rbp,%r12), %rax
  459665:      	movq	%rax, %rdi
  459668:      	xorq	%r9, %rdi
  45966b:      	movq	%rdx, %r10
  45966e:      	subq	%rdi, %r10
  459671:      	orq	%rax, %r10
  459674:      	movq	(%rbp,%r12), %rax
  459679:      	xorq	%r9, %rax
  45967c:      	movq	%rdx, %rdi
  45967f:      	subq	%rax, %rdi
  459682:      	orq	%rax, %rdi
  459685:      	andq	%r8, %r10
  459688:      	andq	%rdi, %r10
  45968b:      	cmpq	%r8, %r10
  45968e:      	jne	0x4596b8 <vize_l4::lang::tsrx::dom::module+0x1788>
  459690:      	addq	$0x10, %r12
  459694:      	cmpq	%r15, %r12
  459697:      	jbe	0x459660 <vize_l4::lang::tsrx::dom::module+0x1730>
  459699:      	jmp	0x4596b8 <vize_l4::lang::tsrx::dom::module+0x1788>
  45969b:      	xorl	%r15d, %r15d
  45969e:      	nop
  4596a0:      	cmpb	$0xa, (%r14,%r15)
  4596a5:      	je	0x4596e4 <vize_l4::lang::tsrx::dom::module+0x17b4>
  4596a7:      	incq	%r15
  4596aa:      	cmpq	%r15, %r12
  4596ad:      	jne	0x4596a0 <vize_l4::lang::tsrx::dom::module+0x1770>
  4596af:      	leaq	-0x10(%rbx), %r15
  4596b3:      	cmpq	%r15, %r12
  4596b6:      	jbe	0x45964c <vize_l4::lang::tsrx::dom::module+0x171c>
  4596b8:      	movq	%r12, %r15
  4596bb:      	cmpq	%r12, %rbx
  4596be:      	leaq	0x120(%rsp), %r12
  4596c6:      	je	0x4597f2 <vize_l4::lang::tsrx::dom::module+0x18c2>
  4596cc:      	nopl	(%rax)
  4596d0:      	cmpb	$0xa, (%r14,%r15)
  4596d5:      	je	0x4596ec <vize_l4::lang::tsrx::dom::module+0x17bc>
  4596d7:      	incq	%r15
  4596da:      	cmpq	%r15, %rbx
  4596dd:      	jne	0x4596d0 <vize_l4::lang::tsrx::dom::module+0x17a0>
  4596df:      	jmp	0x4597f2 <vize_l4::lang::tsrx::dom::module+0x18c2>
  4596e4:      	leaq	0x120(%rsp), %r12
  4596ec:      	leaq	(%r15,%r11), %rbx
  4596f0:      	incq	%rbx
  4596f3:      	addq	%r11, %r15
  4596f6:      	cmpq	%rcx, %r15
  4596f9:      	jae	0x45971b <vize_l4::lang::tsrx::dom::module+0x17eb>
  4596fb:      	movzbl	(%rsi,%r15), %ebp
  459700:      	cmpq	%rcx, %rbx
  459703:      	ja	0x4597d9 <vize_l4::lang::tsrx::dom::module+0x18a9>
  459709:      	movq	%rbx, %r11
  45970c:      	cmpb	$0xa, %bpl
  459710:      	jne	0x4595f6 <vize_l4::lang::tsrx::dom::module+0x16c6>
  459716:      	jmp	0x4597d9 <vize_l4::lang::tsrx::dom::module+0x18a9>
  45971b:      	movq	%rbx, %r11
  45971e:      	cmpq	%rcx, %rbx
  459721:      	jbe	0x4595f6 <vize_l4::lang::tsrx::dom::module+0x16c6>
  459727:      	jmp	0x4597f2 <vize_l4::lang::tsrx::dom::module+0x18c2>
  45972c:      	movq	%r12, 0xc8(%rsp)
  459734:      	leaq	0x120(,%r13), %rcx
  45973c:      	addq	%rbp, %rcx
  45973f:      	movq	%rcx, 0xe0(%rsp)
  459747:      	movl	0x10(%rax), %edx
  45974a:      	movl	0x14(%rax), %ecx
  45974d:      	leaq	0x440(%rsp), %rdi
  459755:      	movl	$0x7, %esi
  45975a:      	callq	0x4b6f60 <<vize_l4::lang::tsrx::Failure>::emit>
  45975f:      	movq	0x450(%rsp), %rax
  459767:      	movq	0x20(%rsp), %rcx
  45976c:      	movq	%rax, 0x18(%rcx)
  459770:      	movdqu	0x440(%rsp), %xmm0
  459779:      	movdqu	%xmm0, 0x8(%rcx)
  45977e:      	movq	$0x1, (%rcx)
  459785:      	cmpq	$0x0, 0x318(%rsp)
  45978e:      	je	0x45979e <vize_l4::lang::tsrx::dom::module+0x186e>
  459790:      	movq	0x320(%rsp), %rdi
  459798:      	callq	*0xaac0a(%rip)          # 0x5043a8 <writev+0x5043a8>
  45979e:      	cmpq	$0x0, 0x330(%rsp)
  4597a7:      	je	0x4597b7 <vize_l4::lang::tsrx::dom::module+0x1887>
  4597a9:      	movq	0x338(%rsp), %rdi
  4597b1:      	callq	*0xaabf1(%rip)          # 0x5043a8 <writev+0x5043a8>
  4597b7:      	cmpq	$0x0, 0x348(%rsp)
  4597c0:      	je	0x458f47 <vize_l4::lang::tsrx::dom::module+0x1017>
  4597c6:      	movq	0x350(%rsp), %rdi
  4597ce:      	callq	*0xaabd4(%rip)          # 0x5043a8 <writev+0x5043a8>
  4597d4:      	jmp	0x458f47 <vize_l4::lang::tsrx::dom::module+0x1017>
  4597d9:      	cmpb	$0xa, %bpl
  4597dd:      	jne	0x4597f2 <vize_l4::lang::tsrx::dom::module+0x18c2>
  4597df:      	movq	0x30(%rsp), %rcx
  4597e4:      	leal	(%rcx,%r15), %r13d
  4597e8:      	incl	%r13d
  4597eb:      	movq	0x8(%rsp), %r8
  4597f0:      	jmp	0x4597fc <vize_l4::lang::tsrx::dom::module+0x18cc>
  4597f2:      	movq	0x8(%rsp), %r8
  4597f7:      	movq	0x30(%rsp), %rcx
  4597fc:      	movq	(%rsp), %rax
  459800:      	cmpl	$0x0, 0x90(%rax)
  459807:      	movq	0x10(%rsp), %r9
  45980c:      	je	0x459823 <vize_l4::lang::tsrx::dom::module+0x18f3>
  45980e:      	movq	0x88(%rax), %rax
  459815:      	movq	0x8(%rax), %rax
  459819:      	cmpl	(%rax), %r13d
  45981c:      	cmovbel	%r13d, %ecx
  459820:      	movl	%ecx, %r13d
  459823:      	movl	%r13d, %ecx
  459826:      	movq	%rcx, (%rsp)
  45982a:      	cmpq	%rcx, %r9
  45982d:      	jae	0x45988c <vize_l4::lang::tsrx::dom::module+0x195c>
  45982f:      	movq	0x128(%rsp), %rcx
  459837:      	testl	%r13d, %r13d
  45983a:      	je	0x4599b5 <vize_l4::lang::tsrx::dom::module+0x1a85>
  459840:      	movzbl	0x137(%rsp), %eax
  459848:      	leal	0x40(%rax), %edx
  45984b:      	movzbl	%dl, %edx
  45984e:      	cmpb	$0x18, %dl
  459851:      	movl	$0x18, %esi
  459856:      	cmovbl	%edx, %esi
  459859:      	cmpb	$-0x28, %al
  45985b:      	movzbl	%sil, %edx
  45985f:      	cmovaeq	%rcx, %rdx
  459863:      	testq	%rdx, %rdx
  459866:      	je	0x45999a <vize_l4::lang::tsrx::dom::module+0x1a6a>
  45986c:      	cmpb	$-0x28, %al
  45986e:      	jb	0x45998b <vize_l4::lang::tsrx::dom::module+0x1a5b>
  459874:      	movq	0x120(%rsp), %rax
  45987c:      	cmpb	$0xa, -0x1(%rax,%rdx)
  459881:      	jne	0x45999a <vize_l4::lang::tsrx::dom::module+0x1a6a>
  459887:      	jmp	0x4599b5 <vize_l4::lang::tsrx::dom::module+0x1a85>
  45988c:      	movq	0x10(%rsp), %rax
  459891:      	testq	%rax, %rax
  459894:      	je	0x459987 <vize_l4::lang::tsrx::dom::module+0x1a57>
  45989a:      	cmpq	(%rsp), %rax
  45989e:      	je	0x4598b8 <vize_l4::lang::tsrx::dom::module+0x1988>
  4598a0:      	testl	%r13d, %r13d
  4598a3:      	je	0x45982f <vize_l4::lang::tsrx::dom::module+0x18ff>
  4598a5:      	movq	0x18(%rsp), %rax
  4598aa:      	movq	(%rsp), %rcx
  4598ae:      	cmpb	$-0x40, (%rax,%rcx)
  4598b2:      	jl	0x45982f <vize_l4::lang::tsrx::dom::module+0x18ff>
  4598b8:      	movq	%r8, %rax
  4598bb:      	shrq	$0x38, %rax
  4598bf:      	xorl	%edx, %edx
  4598c1:      	leaq	-0xc0(%rax), %rbx
  4598c8:      	cmpq	$0x18, %rbx
  4598cc:      	movl	$0x18, %ecx
  4598d1:      	cmovaeq	%rcx, %rbx
  4598d5:      	movq	%r8, %rsi
  4598d8:      	shrq	$0x3b, %rsi
  4598dc:      	cmpl	$0x1b, %esi
  4598df:      	cmovaeq	%rdx, %rbx
  4598e3:      	cmpq	$0xd9, %rax
  4598e9:      	je	0x459903 <vize_l4::lang::tsrx::dom::module+0x19d3>
  4598eb:      	movq	(%rsp), %rdx
  4598ef:      	leaq	(%rbx,%rdx), %rsi
  4598f3:      	cmpl	$0xd8, %eax
  4598f8:      	je	0x45ab59 <vize_l4::lang::tsrx::dom::module+0x2c29>
  4598fe:      	cmpq	%rcx, %rsi
  459901:      	jbe	0x45992c <vize_l4::lang::tsrx::dom::module+0x19fc>
  459903:      	leaq	0x120(%rsp), %rdi
  45990b:      	movq	(%rsp), %rsi
  45990f:      	callq	0x453c00 <<compact_str::repr::Repr>::reserve>
  459914:      	testb	%al, %al
  459916:      	jne	0x45a86d <vize_l4::lang::tsrx::dom::module+0x293d>
  45991c:      	movzbl	0x137(%rsp), %eax
  459924:      	cmpb	$-0x27, %al
  459926:      	je	0x45a91d <vize_l4::lang::tsrx::dom::module+0x29ed>
  45992c:      	cmpb	$-0x28, %al
  45992e:      	jne	0x459938 <vize_l4::lang::tsrx::dom::module+0x1a08>
  459930:      	movq	0x120(%rsp), %r12
  459938:      	addq	%rbx, %r12
  45993b:      	movq	%r12, %rdi
  45993e:      	movq	0x18(%rsp), %rsi
  459943:      	movq	(%rsp), %r14
  459947:      	movq	%r14, %rdx
  45994a:      	callq	*0xaaa68(%rip)          # 0x5043b8 <writev+0x5043b8>
  459950:      	addq	%r14, %rbx
  459953:      	movzbl	0x137(%rsp), %eax
  45995b:      	cmpl	$0xd8, %eax
  459960:      	je	0x459c0a <vize_l4::lang::tsrx::dom::module+0x1cda>
  459966:      	cmpl	$0xd9, %eax
  45996b:      	jne	0x459c17 <vize_l4::lang::tsrx::dom::module+0x1ce7>
  459971:      	leaq	0x120(%rsp), %rdi
  459979:      	movq	%rbx, %rsi
  45997c:      	callq	*0xaabde(%rip)          # 0x504560 <writev+0x504560>
  459982:      	jmp	0x45982f <vize_l4::lang::tsrx::dom::module+0x18ff>
  459987:      	xorl	%ecx, %ecx
  459989:      	jmp	0x4599b5 <vize_l4::lang::tsrx::dom::module+0x1a85>
  45998b:      	leaq	0x120(%rsp), %rax
  459993:      	cmpb	$0xa, -0x1(%rax,%rdx)
  459998:      	je	0x4599b5 <vize_l4::lang::tsrx::dom::module+0x1a85>
  45999a:      	leaq	0x120(%rsp), %rdi
  4599a2:      	movl	$0xa, %esi
  4599a7:      	callq	*0xaab5b(%rip)          # 0x504508 <writev+0x504508>
  4599ad:      	movq	0x128(%rsp), %rcx
  4599b5:      	movzbl	0x137(%rsp), %eax
  4599bd:      	leaq	-0xc0(%rax), %r15
  4599c4:      	cmpq	$0x18, %r15
  4599c8:      	movl	$0x18, %edx
  4599cd:      	cmovaeq	%rdx, %r15
  4599d1:      	cmpq	$0xd8, %rax
  4599d7:      	cmovaeq	%rcx, %r15
  4599db:      	cmpq	$0xd9, %rax
  4599e1:      	je	0x4599f4 <vize_l4::lang::tsrx::dom::module+0x1ac4>
  4599e3:      	leaq	0x2c(%r15), %rcx
  4599e7:      	cmpb	$-0x28, %al
  4599e9:      	je	0x45a87f <vize_l4::lang::tsrx::dom::module+0x294f>
  4599ef:      	cmpq	%rdx, %rcx
  4599f2:      	jbe	0x459a16 <vize_l4::lang::tsrx::dom::module+0x1ae6>
  4599f4:      	leaq	0x120(%rsp), %rdi
  4599fc:      	movl	$0x2c, %esi
  459a01:      	callq	0x453c00 <<compact_str::repr::Repr>::reserve>
  459a06:      	testb	%al, %al
  459a08:      	jne	0x45a86d <vize_l4::lang::tsrx::dom::module+0x293d>
  459a0e:      	movzbl	0x137(%rsp), %eax
  459a16:      	cmpb	$-0x27, %al
  459a18:      	je	0x45a3f0 <vize_l4::lang::tsrx::dom::module+0x24c0>
  459a1e:      	movq	0x120(%rsp), %rdi
  459a26:      	leaq	0x2c(%r15), %rbx
  459a2a:      	cmpb	$-0x28, %al
  459a2c:      	leaq	0x120(%rsp), %r14
  459a34:      	movq	%r14, %rcx
  459a37:      	cmoveq	%rdi, %rcx
  459a3b:      	movups	-0x3d1651(%rip), %xmm0  # 0x883f1 <anon.927d0ebd0d268b60148ab5cbcc890fcf.139.llvm.6350790402596999557+0x77>
  459a42:      	movups	%xmm0, 0x1c(%rcx,%r15)
  459a48:      	movups	-0x3d166a(%rip), %xmm0  # 0x883e5 <anon.927d0ebd0d268b60148ab5cbcc890fcf.139.llvm.6350790402596999557+0x6b>
  459a4f:      	movups	%xmm0, 0x10(%rcx,%r15)
  459a55:      	movdqu	-0x3d1688(%rip), %xmm0  # 0x883d5 <anon.927d0ebd0d268b60148ab5cbcc890fcf.139.llvm.6350790402596999557+0x5b>
  459a5d:      	movdqu	%xmm0, (%rcx,%r15)
  459a63:      	je	0x459a8d <vize_l4::lang::tsrx::dom::module+0x1b5d>
  459a65:      	movzbl	%al, %ecx
  459a68:      	cmpl	$0xd9, %ecx
  459a6e:      	jne	0x459a99 <vize_l4::lang::tsrx::dom::module+0x1b69>
  459a70:      	testq	%rbx, %rbx
  459a73:      	je	0x459ab3 <vize_l4::lang::tsrx::dom::module+0x1b83>
  459a75:      	movq	0x128(%rsp), %rsi
  459a7d:      	cmpq	%rsi, %rbx
  459a80:      	jae	0x459aad <vize_l4::lang::tsrx::dom::module+0x1b7d>
  459a82:      	cmpb	$-0x40, (%rdi,%rbx)
  459a86:      	jge	0x459ab3 <vize_l4::lang::tsrx::dom::module+0x1b83>
  459a88:      	jmp	0x45a488 <vize_l4::lang::tsrx::dom::module+0x2558>
  459a8d:      	movq	%rbx, 0x128(%rsp)
  459a95:      	movb	$-0x28, %al
  459a97:      	jmp	0x459acf <vize_l4::lang::tsrx::dom::module+0x1b9f>
  459a99:      	cmpq	$0x18, %rbx
  459a9d:      	jae	0x459acf <vize_l4::lang::tsrx::dom::module+0x1b9f>
  459a9f:      	orb	$-0x40, %bl
  459aa2:      	movb	%bl, 0x137(%rsp)
  459aa9:      	movl	%ebx, %eax
  459aab:      	jmp	0x459acf <vize_l4::lang::tsrx::dom::module+0x1b9f>
  459aad:      	jne	0x45a488 <vize_l4::lang::tsrx::dom::module+0x2558>
  459ab3:      	movq	%rbx, 0x128(%rsp)
  459abb:      	movabsq	$-0x2700000000000000, %rax # imm = 0xD900000000000000
  459ac5:      	movq	%rax, 0x130(%rsp)
  459acd:      	movb	$-0x27, %al
  459acf:      	movq	0x248(%rsp), %r12
  459ad7:      	movq	0x250(%rsp), %rsi
  459adf:      	testq	%rsi, %rsi
  459ae2:      	movq	%rsi, 0x118(%rsp)
  459aea:      	je	0x459c52 <vize_l4::lang::tsrx::dom::module+0x1d22>
  459af0:      	imulq	$0x78, %rsi, %rcx
  459af4:      	addq	%r12, %rcx
  459af7:      	movq	%r12, %rdx
  459afa:      	jmp	0x459b0d <vize_l4::lang::tsrx::dom::module+0x1bdd>
  459afc:      	nopl	(%rax)
  459b00:      	addq	$0x78, %rdx
  459b04:      	cmpq	%rcx, %rdx
  459b07:      	je	0x459c52 <vize_l4::lang::tsrx::dom::module+0x1d22>
  459b0d:      	cmpq	$0x0, (%rdx)
  459b11:      	js	0x459b00 <vize_l4::lang::tsrx::dom::module+0x1bd0>
  459b13:      	cmpq	$0x0, 0x20(%rdx)
  459b18:      	je	0x459b00 <vize_l4::lang::tsrx::dom::module+0x1bd0>
  459b1a:      	movq	0x128(%rsp), %rdx
  459b22:      	movzbl	%al, %esi
  459b25:      	leaq	-0xc0(%rsi), %rbx
  459b2c:      	cmpq	$0x18, %rbx
  459b30:      	movl	$0x18, %ecx
  459b35:      	cmovaeq	%rcx, %rbx
  459b39:      	cmpb	$-0x28, %sil
  459b3d:      	cmovaeq	%rdx, %rbx
  459b41:      	cmpb	$-0x27, %sil
  459b45:      	je	0x459b58 <vize_l4::lang::tsrx::dom::module+0x1c28>
  459b47:      	leaq	0x17(%rbx), %rdx
  459b4b:      	cmpb	$-0x28, %al
  459b4d:      	je	0x45ab32 <vize_l4::lang::tsrx::dom::module+0x2c02>
  459b53:      	cmpq	%rcx, %rdx
  459b56:      	jbe	0x459b7a <vize_l4::lang::tsrx::dom::module+0x1c4a>
  459b58:      	leaq	0x120(%rsp), %rdi
  459b60:      	movl	$0x17, %esi
  459b65:      	callq	0x453c00 <<compact_str::repr::Repr>::reserve>
  459b6a:      	testb	%al, %al
  459b6c:      	jne	0x45a86d <vize_l4::lang::tsrx::dom::module+0x293d>
  459b72:      	movzbl	0x137(%rsp), %eax
  459b7a:      	cmpb	$-0x27, %al
  459b7c:      	je	0x45a8d0 <vize_l4::lang::tsrx::dom::module+0x29a0>
  459b82:      	cmpb	$-0x28, %al
  459b84:      	jne	0x459b8e <vize_l4::lang::tsrx::dom::module+0x1c5e>
  459b86:      	movq	0x120(%rsp), %r14
  459b8e:      	movdqu	-0x3d1795(%rip), %xmm0  # 0x88401 <anon.927d0ebd0d268b60148ab5cbcc890fcf.139.llvm.6350790402596999557+0x87>
  459b96:      	movdqu	%xmm0, (%r14,%rbx)
  459b9c:      	movabsq	$0x7372747441657375, %rax # imm = 0x7372747441657375
  459ba6:      	movq	%rax, 0xf(%r14,%rbx)
  459bab:      	addq	$0x17, %rbx
  459baf:      	movzbl	0x137(%rsp), %eax
  459bb7:      	cmpl	$0xd8, %eax
  459bbc:      	je	0x459bea <vize_l4::lang::tsrx::dom::module+0x1cba>
  459bbe:      	cmpl	$0xd9, %eax
  459bc3:      	jne	0x459bf6 <vize_l4::lang::tsrx::dom::module+0x1cc6>
  459bc5:      	testq	%rbx, %rbx
  459bc8:      	je	0x459c36 <vize_l4::lang::tsrx::dom::module+0x1d06>
  459bca:      	movq	0x120(%rsp), %rdi
  459bd2:      	movq	0x128(%rsp), %rsi
  459bda:      	cmpq	%rsi, %rbx
  459bdd:      	jae	0x459c30 <vize_l4::lang::tsrx::dom::module+0x1d00>
  459bdf:      	cmpb	$-0x40, (%rdi,%rbx)
  459be3:      	jge	0x459c36 <vize_l4::lang::tsrx::dom::module+0x1d06>
  459be5:      	jmp	0x45a488 <vize_l4::lang::tsrx::dom::module+0x2558>
  459bea:      	movq	%rbx, 0x128(%rsp)
  459bf2:      	movb	$-0x28, %al
  459bf4:      	jmp	0x459c52 <vize_l4::lang::tsrx::dom::module+0x1d22>
  459bf6:      	cmpq	$0x18, %rbx
  459bfa:      	jae	0x459c52 <vize_l4::lang::tsrx::dom::module+0x1d22>
  459bfc:      	orb	$-0x40, %bl
  459bff:      	movb	%bl, 0x137(%rsp)
  459c06:      	movl	%ebx, %eax
  459c08:      	jmp	0x459c52 <vize_l4::lang::tsrx::dom::module+0x1d22>
  459c0a:      	movq	%rbx, 0x128(%rsp)
  459c12:      	jmp	0x45982f <vize_l4::lang::tsrx::dom::module+0x18ff>
  459c17:      	cmpq	$0x18, %rbx
  459c1b:      	jae	0x45982f <vize_l4::lang::tsrx::dom::module+0x18ff>
  459c21:      	orb	$-0x40, %bl
  459c24:      	movb	%bl, 0x137(%rsp)
  459c2b:      	jmp	0x45982f <vize_l4::lang::tsrx::dom::module+0x18ff>
  459c30:      	jne	0x45a488 <vize_l4::lang::tsrx::dom::module+0x2558>
  459c36:      	movq	%rbx, 0x128(%rsp)
  459c3e:      	movabsq	$-0x2700000000000000, %rax # imm = 0xD900000000000000
  459c48:      	movq	%rax, 0x130(%rsp)
  459c50:      	movb	$-0x27, %al
  459c52:      	movabsq	$-0x7fffffffffffffff, %rcx # imm = 0x8000000000000001
  459c5c:      	movq	%rcx, 0x8(%rsp)
  459c61:      	movq	$0x2c, 0x448(%rsp)
  459c6d:      	movups	-0x3d1cb4(%rip), %xmm0  # 0x87fc0 <anon.41ae671dfb6753abe64938569cb21b0d.96.llvm.14327295078151422005+0x396>
  459c74:      	movups	%xmm0, 0x450(%rsp)
  459c7c:      	movups	-0x3d1cb3(%rip), %xmm0  # 0x87fd0 <anon.41ae671dfb6753abe64938569cb21b0d.96.llvm.14327295078151422005+0x3a6>
  459c83:      	movups	%xmm0, 0x460(%rsp)
  459c8b:      	movdqu	-0x3d1cb7(%rip), %xmm0  # 0x87fdc <anon.41ae671dfb6753abe64938569cb21b0d.96.llvm.14327295078151422005+0x3b2>
  459c93:      	movdqu	%xmm0, 0x46c(%rsp)
  459c9c:      	xorl	%ecx, %ecx
  459c9e:      	leaq	-0x3d1845(%rip), %rbx   # 0x88460 <anon.927d0ebd0d268b60148ab5cbcc890fcf.139.llvm.6350790402596999557+0xe6>
  459ca5:      	leaq	0xa886c(%rip), %rsi     # 0x502518 <anon.41ae671dfb6753abe64938569cb21b0d.69.llvm.14327295078151422005+0x278>
  459cac:      	leaq	-0x3d16f3(%rip), %rdi   # 0x885c0 <anon.927d0ebd0d268b60148ab5cbcc890fcf.139.llvm.6350790402596999557+0x246>
  459cb3:      	leaq	-0x3d16ca(%rip), %r8    # 0x885f0 <anon.927d0ebd0d268b60148ab5cbcc890fcf.139.llvm.6350790402596999557+0x276>
  459cba:      	leaq	0xa89b7(%rip), %r9      # 0x502678 <anon.41ae671dfb6753abe64938569cb21b0d.69.llvm.14327295078151422005+0x3d8>
  459cc1:      	movq	%rcx, %r15
  459cc4:      	nopw	%cs:(%rax,%rax)
  459cd0:      	movzbl	0x450(%rsp,%r15), %ecx
  459cd9:      	movq	0xa8(%rsp), %rdx
  459ce1:      	testq	%rdx, (%rbx,%rcx,8)
  459ce5:      	jne	0x459cf5 <vize_l4::lang::tsrx::dom::module+0x1dc5>
  459ce7:      	incq	%r15
  459cea:      	cmpq	$0x2c, %r15
  459cee:      	jne	0x459cd0 <vize_l4::lang::tsrx::dom::module+0x1da0>
  459cf0:      	jmp	0x45a305 <vize_l4::lang::tsrx::dom::module+0x23d5>
  459cf5:      	leal	(,%rcx,8), %edx
  459cfc:      	movq	(%rdx,%rsi), %rsi
  459d00:      	movq	%rsi, 0x258(%rsp)
  459d08:      	movzbl	(%rcx,%rdi), %ebp
  459d0c:      	movzbl	(%rcx,%r8), %ecx
  459d11:      	movq	%rcx, 0x30(%rsp)
  459d16:      	movq	(%rdx,%r9), %rcx
  459d1a:      	movq	%rcx, 0xa0(%rsp)
  459d22:      	movq	0x128(%rsp), %rcx
  459d2a:      	movzbl	%al, %edx
  459d2d:      	leaq	-0xc0(%rdx), %r14
  459d34:      	cmpq	$0x18, %r14
  459d38:      	movl	$0x18, %esi
  459d3d:      	cmovaeq	%rsi, %r14
  459d41:      	cmpb	$-0x28, %dl
  459d44:      	cmovaeq	%rcx, %r14
  459d48:      	cmpb	$-0x27, %dl
  459d4b:      	je	0x459d63 <vize_l4::lang::tsrx::dom::module+0x1e33>
  459d4d:      	movl	$0x18, %ecx
  459d52:      	cmpb	$-0x28, %al
  459d54:      	je	0x45a249 <vize_l4::lang::tsrx::dom::module+0x2319>
  459d5a:      	leaq	0x2(%r14), %rdx
  459d5e:      	cmpq	%rcx, %rdx
  459d61:      	jbe	0x459d85 <vize_l4::lang::tsrx::dom::module+0x1e55>
  459d63:      	movl	$0x2, %esi
  459d68:      	leaq	0x120(%rsp), %rdi
  459d70:      	callq	0x453c00 <<compact_str::repr::Repr>::reserve>
  459d75:      	testb	%al, %al
  459d77:      	jne	0x45a3c2 <vize_l4::lang::tsrx::dom::module+0x2492>
  459d7d:      	movzbl	0x137(%rsp), %eax
  459d85:      	cmpb	$-0x27, %al
  459d87:      	je	0x45a19d <vize_l4::lang::tsrx::dom::module+0x226d>
  459d8d:      	leaq	0x120(%rsp), %rcx
  459d95:      	cmpb	$-0x28, %al
  459d97:      	jne	0x459da1 <vize_l4::lang::tsrx::dom::module+0x1e71>
  459d99:      	movq	0x120(%rsp), %rcx
  459da1:      	movw	$0x202c, (%rcx,%r14)    # imm = 0x202C
  459da8:      	addq	$0x2, %r14
  459dac:      	movzbl	0x137(%rsp), %eax
  459db4:      	cmpl	$0xd8, %eax
  459db9:      	je	0x459de8 <vize_l4::lang::tsrx::dom::module+0x1eb8>
  459dbb:      	cmpl	$0xd9, %eax
  459dc0:      	jne	0x459df4 <vize_l4::lang::tsrx::dom::module+0x1ec4>
  459dc2:      	testq	%r14, %r14
  459dc5:      	je	0x459e11 <vize_l4::lang::tsrx::dom::module+0x1ee1>
  459dc7:      	movq	0x120(%rsp), %rdi
  459dcf:      	movq	0x128(%rsp), %rsi
  459dd7:      	cmpq	%rsi, %r14
  459dda:      	jae	0x459e0b <vize_l4::lang::tsrx::dom::module+0x1edb>
  459ddc:      	cmpb	$-0x41, (%rdi,%r14)
  459de1:      	jg	0x459e11 <vize_l4::lang::tsrx::dom::module+0x1ee1>
  459de3:      	jmp	0x45abec <vize_l4::lang::tsrx::dom::module+0x2cbc>
  459de8:      	movq	%r14, 0x128(%rsp)
  459df0:      	movb	$-0x28, %al
  459df2:      	jmp	0x459e2d <vize_l4::lang::tsrx::dom::module+0x1efd>
  459df4:      	cmpq	$0x18, %r14
  459df8:      	jae	0x459e2d <vize_l4::lang::tsrx::dom::module+0x1efd>
  459dfa:      	orb	$-0x40, %r14b
  459dfe:      	movb	%r14b, 0x137(%rsp)
  459e06:      	movl	%r14d, %eax
  459e09:      	jmp	0x459e2d <vize_l4::lang::tsrx::dom::module+0x1efd>
  459e0b:      	jne	0x45abec <vize_l4::lang::tsrx::dom::module+0x2cbc>
  459e11:      	movq	%r14, 0x128(%rsp)
  459e19:      	movabsq	$-0x2700000000000000, %rax # imm = 0xD900000000000000
  459e23:      	movq	%rax, 0x130(%rsp)
  459e2b:      	movb	$-0x27, %al
  459e2d:      	movq	0x128(%rsp), %rcx
  459e35:      	movzbl	%al, %edx
  459e38:      	leaq	-0xc0(%rdx), %r14
  459e3f:      	cmpq	$0x18, %r14
  459e43:      	movl	$0x18, %esi
  459e48:      	cmovaeq	%rsi, %r14
  459e4c:      	cmpb	$-0x28, %dl
  459e4f:      	cmovaeq	%rcx, %r14
  459e53:      	cmpb	$-0x27, %dl
  459e56:      	je	0x459e6e <vize_l4::lang::tsrx::dom::module+0x1f3e>
  459e58:      	movl	$0x18, %ecx
  459e5d:      	cmpb	$-0x28, %al
  459e5f:      	je	0x45a277 <vize_l4::lang::tsrx::dom::module+0x2347>
  459e65:      	leaq	(%r14,%rbp), %rdx
  459e69:      	cmpq	%rcx, %rdx
  459e6c:      	jbe	0x459e8e <vize_l4::lang::tsrx::dom::module+0x1f5e>
  459e6e:      	leaq	0x120(%rsp), %rdi
  459e76:      	movq	%rbp, %rsi
  459e79:      	callq	0x453c00 <<compact_str::repr::Repr>::reserve>
  459e7e:      	testb	%al, %al
  459e80:      	jne	0x45a3c2 <vize_l4::lang::tsrx::dom::module+0x2492>
  459e86:      	movzbl	0x137(%rsp), %eax
  459e8e:      	cmpb	$-0x27, %al
  459e90:      	je	0x45a1c8 <vize_l4::lang::tsrx::dom::module+0x2298>
  459e96:      	leaq	0x120(%rsp), %rdi
  459e9e:      	cmpb	$-0x28, %al
  459ea0:      	jne	0x459eaa <vize_l4::lang::tsrx::dom::module+0x1f7a>
  459ea2:      	movq	0x120(%rsp), %rdi
  459eaa:      	addq	%r14, %rdi
  459ead:      	movq	0x258(%rsp), %rsi
  459eb5:      	movq	%rbp, %rdx
  459eb8:      	callq	*0xaa4fa(%rip)          # 0x5043b8 <writev+0x5043b8>
  459ebe:      	addq	%rbp, %r14
  459ec1:      	movzbl	0x137(%rsp), %eax
  459ec9:      	cmpl	$0xd8, %eax
  459ece:      	je	0x459efd <vize_l4::lang::tsrx::dom::module+0x1fcd>
  459ed0:      	cmpl	$0xd9, %eax
  459ed5:      	jne	0x459f09 <vize_l4::lang::tsrx::dom::module+0x1fd9>
  459ed7:      	testq	%r14, %r14
  459eda:      	je	0x459f26 <vize_l4::lang::tsrx::dom::module+0x1ff6>
  459edc:      	movq	0x120(%rsp), %rdi
  459ee4:      	movq	0x128(%rsp), %rsi
  459eec:      	cmpq	%rsi, %r14
  459eef:      	jae	0x459f20 <vize_l4::lang::tsrx::dom::module+0x1ff0>
  459ef1:      	cmpb	$-0x41, (%rdi,%r14)
  459ef6:      	jg	0x459f26 <vize_l4::lang::tsrx::dom::module+0x1ff6>
  459ef8:      	jmp	0x45abec <vize_l4::lang::tsrx::dom::module+0x2cbc>
  459efd:      	movq	%r14, 0x128(%rsp)
  459f05:      	movb	$-0x28, %al
  459f07:      	jmp	0x459f42 <vize_l4::lang::tsrx::dom::module+0x2012>
  459f09:      	cmpq	$0x18, %r14
  459f0d:      	jae	0x459f42 <vize_l4::lang::tsrx::dom::module+0x2012>
  459f0f:      	orb	$-0x40, %r14b
  459f13:      	movb	%r14b, 0x137(%rsp)
  459f1b:      	movl	%r14d, %eax
  459f1e:      	jmp	0x459f42 <vize_l4::lang::tsrx::dom::module+0x2012>
  459f20:      	jne	0x45abec <vize_l4::lang::tsrx::dom::module+0x2cbc>
  459f26:      	movq	%r14, 0x128(%rsp)
  459f2e:      	movabsq	$-0x2700000000000000, %rax # imm = 0xD900000000000000
  459f38:      	movq	%rax, 0x130(%rsp)
  459f40:      	movb	$-0x27, %al
  459f42:      	movq	0x128(%rsp), %rcx
  459f4a:      	movzbl	%al, %edx
  459f4d:      	leaq	-0xc0(%rdx), %r14
  459f54:      	cmpq	$0x18, %r14
  459f58:      	movl	$0x18, %esi
  459f5d:      	cmovaeq	%rsi, %r14
  459f61:      	cmpb	$-0x28, %dl
  459f64:      	cmovaeq	%rcx, %r14
  459f68:      	cmpb	$-0x27, %dl
  459f6b:      	je	0x459f83 <vize_l4::lang::tsrx::dom::module+0x2053>
  459f6d:      	movl	$0x18, %ecx
  459f72:      	cmpb	$-0x28, %al
  459f74:      	je	0x45a2a5 <vize_l4::lang::tsrx::dom::module+0x2375>
  459f7a:      	leaq	0x4(%r14), %rdx
  459f7e:      	cmpq	%rcx, %rdx
  459f81:      	jbe	0x459fa5 <vize_l4::lang::tsrx::dom::module+0x2075>
  459f83:      	movl	$0x4, %esi
  459f88:      	leaq	0x120(%rsp), %rdi
  459f90:      	callq	0x453c00 <<compact_str::repr::Repr>::reserve>
  459f95:      	testb	%al, %al
  459f97:      	jne	0x45a3c2 <vize_l4::lang::tsrx::dom::module+0x2492>
  459f9d:      	movzbl	0x137(%rsp), %eax
  459fa5:      	cmpb	$-0x27, %al
  459fa7:      	je	0x45a1f3 <vize_l4::lang::tsrx::dom::module+0x22c3>
  459fad:      	leaq	0x120(%rsp), %rcx
  459fb5:      	cmpb	$-0x28, %al
  459fb7:      	jne	0x459fc1 <vize_l4::lang::tsrx::dom::module+0x2091>
  459fb9:      	movq	0x120(%rsp), %rcx
  459fc1:      	movl	$0x20736120, (%rcx,%r14) # imm = 0x20736120
  459fc9:      	addq	$0x4, %r14
  459fcd:      	movzbl	0x137(%rsp), %eax
  459fd5:      	cmpl	$0xd8, %eax
  459fda:      	je	0x45a009 <vize_l4::lang::tsrx::dom::module+0x20d9>
  459fdc:      	cmpl	$0xd9, %eax
  459fe1:      	jne	0x45a015 <vize_l4::lang::tsrx::dom::module+0x20e5>
  459fe3:      	testq	%r14, %r14
  459fe6:      	je	0x45a032 <vize_l4::lang::tsrx::dom::module+0x2102>
  459fe8:      	movq	0x120(%rsp), %rdi
  459ff0:      	movq	0x128(%rsp), %rsi
  459ff8:      	cmpq	%rsi, %r14
  459ffb:      	jae	0x45a02c <vize_l4::lang::tsrx::dom::module+0x20fc>
  459ffd:      	cmpb	$-0x41, (%rdi,%r14)
  45a002:      	jg	0x45a032 <vize_l4::lang::tsrx::dom::module+0x2102>
  45a004:      	jmp	0x45abec <vize_l4::lang::tsrx::dom::module+0x2cbc>
  45a009:      	movq	%r14, 0x128(%rsp)
  45a011:      	movb	$-0x28, %al
  45a013:      	jmp	0x45a04e <vize_l4::lang::tsrx::dom::module+0x211e>
  45a015:      	cmpq	$0x18, %r14
  45a019:      	jae	0x45a04e <vize_l4::lang::tsrx::dom::module+0x211e>
  45a01b:      	orb	$-0x40, %r14b
  45a01f:      	movb	%r14b, 0x137(%rsp)
  45a027:      	movl	%r14d, %eax
  45a02a:      	jmp	0x45a04e <vize_l4::lang::tsrx::dom::module+0x211e>
  45a02c:      	jne	0x45abec <vize_l4::lang::tsrx::dom::module+0x2cbc>
  45a032:      	movq	%r14, 0x128(%rsp)
  45a03a:      	movabsq	$-0x2700000000000000, %rax # imm = 0xD900000000000000
  45a044:      	movq	%rax, 0x130(%rsp)
  45a04c:      	movb	$-0x27, %al
  45a04e:      	movq	0x128(%rsp), %rcx
  45a056:      	movzbl	%al, %edx
  45a059:      	leaq	-0xc0(%rdx), %r14
  45a060:      	cmpq	$0x18, %r14
  45a064:      	movl	$0x18, %esi
  45a069:      	cmovaeq	%rsi, %r14
  45a06d:      	cmpb	$-0x28, %dl
  45a070:      	cmovaeq	%rcx, %r14
  45a074:      	cmpb	$-0x27, %dl
  45a077:      	je	0x45a093 <vize_l4::lang::tsrx::dom::module+0x2163>
  45a079:      	movl	$0x18, %ecx
  45a07e:      	cmpb	$-0x28, %al
  45a080:      	je	0x45a2d3 <vize_l4::lang::tsrx::dom::module+0x23a3>
  45a086:      	movq	0x30(%rsp), %rdx
  45a08b:      	addq	%r14, %rdx
  45a08e:      	cmpq	%rcx, %rdx
  45a091:      	jbe	0x45a0b5 <vize_l4::lang::tsrx::dom::module+0x2185>
  45a093:      	leaq	0x120(%rsp), %rdi
  45a09b:      	movq	0x30(%rsp), %rsi
  45a0a0:      	callq	0x453c00 <<compact_str::repr::Repr>::reserve>
  45a0a5:      	testb	%al, %al
  45a0a7:      	jne	0x45a3c2 <vize_l4::lang::tsrx::dom::module+0x2492>
  45a0ad:      	movzbl	0x137(%rsp), %eax
  45a0b5:      	cmpb	$-0x27, %al
  45a0b7:      	je	0x45a21e <vize_l4::lang::tsrx::dom::module+0x22ee>
  45a0bd:      	leaq	0x120(%rsp), %rdi
  45a0c5:      	cmpb	$-0x28, %al
  45a0c7:      	jne	0x45a0d1 <vize_l4::lang::tsrx::dom::module+0x21a1>
  45a0c9:      	movq	0x120(%rsp), %rdi
  45a0d1:      	addq	%r14, %rdi
  45a0d4:      	movq	0xa0(%rsp), %rsi
  45a0dc:      	movq	0x30(%rsp), %rbp
  45a0e1:      	movq	%rbp, %rdx
  45a0e4:      	callq	*0xaa2ce(%rip)          # 0x5043b8 <writev+0x5043b8>
  45a0ea:      	addq	%rbp, %r14
  45a0ed:      	movzbl	0x137(%rsp), %eax
  45a0f5:      	cmpl	$0xd8, %eax
  45a0fa:      	je	0x45a129 <vize_l4::lang::tsrx::dom::module+0x21f9>
  45a0fc:      	cmpl	$0xd9, %eax
  45a101:      	jne	0x45a135 <vize_l4::lang::tsrx::dom::module+0x2205>
  45a103:      	testq	%r14, %r14
  45a106:      	je	0x45a152 <vize_l4::lang::tsrx::dom::module+0x2222>
  45a108:      	movq	0x120(%rsp), %rdi
  45a110:      	movq	0x128(%rsp), %rsi
  45a118:      	cmpq	%rsi, %r14
  45a11b:      	jae	0x45a14c <vize_l4::lang::tsrx::dom::module+0x221c>
  45a11d:      	cmpb	$-0x40, (%rdi,%r14)
  45a122:      	jge	0x45a152 <vize_l4::lang::tsrx::dom::module+0x2222>
  45a124:      	jmp	0x45abec <vize_l4::lang::tsrx::dom::module+0x2cbc>
  45a129:      	movq	%r14, 0x128(%rsp)
  45a131:      	movb	$-0x28, %al
  45a133:      	jmp	0x45a16e <vize_l4::lang::tsrx::dom::module+0x223e>
  45a135:      	cmpq	$0x18, %r14
  45a139:      	jae	0x45a16e <vize_l4::lang::tsrx::dom::module+0x223e>
  45a13b:      	orb	$-0x40, %r14b
  45a13f:      	movb	%r14b, 0x137(%rsp)
  45a147:      	movl	%r14d, %eax
  45a14a:      	jmp	0x45a16e <vize_l4::lang::tsrx::dom::module+0x223e>
  45a14c:      	jne	0x45abec <vize_l4::lang::tsrx::dom::module+0x2cbc>
  45a152:      	movq	%r14, 0x128(%rsp)
  45a15a:      	movabsq	$-0x2700000000000000, %rax # imm = 0xD900000000000000
  45a164:      	movq	%rax, 0x130(%rsp)
  45a16c:      	movb	$-0x27, %al
  45a16e:      	leaq	0x1(%r15), %rcx
  45a172:      	cmpq	$0x2b, %r15
  45a176:      	leaq	0xa839b(%rip), %rsi     # 0x502518 <anon.41ae671dfb6753abe64938569cb21b0d.69.llvm.14327295078151422005+0x278>
  45a17d:      	leaq	-0x3d1bc4(%rip), %rdi   # 0x885c0 <anon.927d0ebd0d268b60148ab5cbcc890fcf.139.llvm.6350790402596999557+0x246>
  45a184:      	leaq	-0x3d1b9b(%rip), %r8    # 0x885f0 <anon.927d0ebd0d268b60148ab5cbcc890fcf.139.llvm.6350790402596999557+0x276>
  45a18b:      	leaq	0xa84e6(%rip), %r9      # 0x502678 <anon.41ae671dfb6753abe64938569cb21b0d.69.llvm.14327295078151422005+0x3d8>
  45a192:      	jne	0x459cc1 <vize_l4::lang::tsrx::dom::module+0x1d91>
  45a198:      	jmp	0x45a305 <vize_l4::lang::tsrx::dom::module+0x23d5>
  45a19d:      	leaq	0x120(%rsp), %rdi
  45a1a5:      	callq	*0xaa355(%rip)          # 0x504500 <writev+0x504500>
  45a1ab:      	movzbl	0x137(%rsp), %eax
  45a1b3:      	leaq	0x120(%rsp), %rcx
  45a1bb:      	cmpb	$-0x28, %al
  45a1bd:      	je	0x459d99 <vize_l4::lang::tsrx::dom::module+0x1e69>
  45a1c3:      	jmp	0x459da1 <vize_l4::lang::tsrx::dom::module+0x1e71>
  45a1c8:      	leaq	0x120(%rsp), %rdi
  45a1d0:      	callq	*0xaa32a(%rip)          # 0x504500 <writev+0x504500>
  45a1d6:      	movzbl	0x137(%rsp), %eax
  45a1de:      	leaq	0x120(%rsp), %rdi
  45a1e6:      	cmpb	$-0x28, %al
  45a1e8:      	je	0x459ea2 <vize_l4::lang::tsrx::dom::module+0x1f72>
  45a1ee:      	jmp	0x459eaa <vize_l4::lang::tsrx::dom::module+0x1f7a>
  45a1f3:      	leaq	0x120(%rsp), %rdi
  45a1fb:      	callq	*0xaa2ff(%rip)          # 0x504500 <writev+0x504500>
  45a201:      	movzbl	0x137(%rsp), %eax
  45a209:      	leaq	0x120(%rsp), %rcx
  45a211:      	cmpb	$-0x28, %al
  45a213:      	je	0x459fb9 <vize_l4::lang::tsrx::dom::module+0x2089>
  45a219:      	jmp	0x459fc1 <vize_l4::lang::tsrx::dom::module+0x2091>
  45a21e:      	leaq	0x120(%rsp), %rdi
  45a226:      	callq	*0xaa2d4(%rip)          # 0x504500 <writev+0x504500>
  45a22c:      	movzbl	0x137(%rsp), %eax
  45a234:      	leaq	0x120(%rsp), %rdi
  45a23c:      	cmpb	$-0x28, %al
  45a23e:      	je	0x45a0c9 <vize_l4::lang::tsrx::dom::module+0x2199>
  45a244:      	jmp	0x45a0d1 <vize_l4::lang::tsrx::dom::module+0x21a1>
  45a249:      	movq	0x130(%rsp), %rax
  45a251:      	movq	%rax, %rcx
  45a254:      	movabsq	$0xffffffffffffff, %rdx # imm = 0xFFFFFFFFFFFFFF
  45a25e:      	andq	%rdx, %rcx
  45a261:      	shrq	$0x38, %rax
  45a265:      	leaq	0x2(%r14), %rdx
  45a269:      	cmpq	%rcx, %rdx
  45a26c:      	ja	0x459d63 <vize_l4::lang::tsrx::dom::module+0x1e33>
  45a272:      	jmp	0x459d85 <vize_l4::lang::tsrx::dom::module+0x1e55>
  45a277:      	movq	0x130(%rsp), %rax
  45a27f:      	movq	%rax, %rcx
  45a282:      	movabsq	$0xffffffffffffff, %rdx # imm = 0xFFFFFFFFFFFFFF
  45a28c:      	andq	%rdx, %rcx
  45a28f:      	shrq	$0x38, %rax
  45a293:      	leaq	(%r14,%rbp), %rdx
  45a297:      	cmpq	%rcx, %rdx
  45a29a:      	ja	0x459e6e <vize_l4::lang::tsrx::dom::module+0x1f3e>
  45a2a0:      	jmp	0x459e8e <vize_l4::lang::tsrx::dom::module+0x1f5e>
  45a2a5:      	movq	0x130(%rsp), %rax
  45a2ad:      	movq	%rax, %rcx
  45a2b0:      	movabsq	$0xffffffffffffff, %rdx # imm = 0xFFFFFFFFFFFFFF
  45a2ba:      	andq	%rdx, %rcx
  45a2bd:      	shrq	$0x38, %rax
  45a2c1:      	leaq	0x4(%r14), %rdx
  45a2c5:      	cmpq	%rcx, %rdx
  45a2c8:      	ja	0x459f83 <vize_l4::lang::tsrx::dom::module+0x2053>
  45a2ce:      	jmp	0x459fa5 <vize_l4::lang::tsrx::dom::module+0x2075>
  45a2d3:      	movq	0x130(%rsp), %rax
  45a2db:      	movq	%rax, %rcx
  45a2de:      	movabsq	$0xffffffffffffff, %rdx # imm = 0xFFFFFFFFFFFFFF
  45a2e8:      	andq	%rdx, %rcx
  45a2eb:      	shrq	$0x38, %rax
  45a2ef:      	movq	0x30(%rsp), %rdx
  45a2f4:      	addq	%r14, %rdx
  45a2f7:      	cmpq	%rcx, %rdx
  45a2fa:      	ja	0x45a093 <vize_l4::lang::tsrx::dom::module+0x2163>
  45a300:      	jmp	0x45a0b5 <vize_l4::lang::tsrx::dom::module+0x2185>
  45a305:      	movq	0x128(%rsp), %rdx
  45a30d:      	movzbl	%al, %esi
  45a310:      	leaq	-0xc0(%rsi), %rbx
  45a317:      	cmpq	$0x18, %rbx
  45a31b:      	movl	$0x18, %ecx
  45a320:      	cmovaeq	%rcx, %rbx
  45a324:      	cmpb	$-0x28, %sil
  45a328:      	cmovaeq	%rdx, %rbx
  45a32c:      	cmpb	$-0x27, %sil
  45a330:      	je	0x45a343 <vize_l4::lang::tsrx::dom::module+0x2413>
  45a332:      	leaq	0xf(%rbx), %rdx
  45a336:      	cmpb	$-0x28, %al
  45a338:      	je	0x45a8a6 <vize_l4::lang::tsrx::dom::module+0x2976>
  45a33e:      	cmpq	%rcx, %rdx
  45a341:      	jbe	0x45a365 <vize_l4::lang::tsrx::dom::module+0x2435>
  45a343:      	leaq	0x120(%rsp), %rdi
  45a34b:      	movl	$0xf, %esi
  45a350:      	callq	0x453c00 <<compact_str::repr::Repr>::reserve>
  45a355:      	testb	%al, %al
  45a357:      	jne	0x45a86d <vize_l4::lang::tsrx::dom::module+0x293d>
  45a35d:      	movzbl	0x137(%rsp), %eax
  45a365:      	cmpb	$-0x27, %al
  45a367:      	je	0x45a40b <vize_l4::lang::tsrx::dom::module+0x24db>
  45a36d:      	cmpb	$-0x28, %al
  45a36f:      	jne	0x45a429 <vize_l4::lang::tsrx::dom::module+0x24f9>
  45a375:      	movq	0x120(%rsp), %rax
  45a37d:      	jmp	0x45a431 <vize_l4::lang::tsrx::dom::module+0x2501>
  45a382:      	movq	0x8(%rsp), %rax
  45a387:      	movq	%rax, 0xc8(%rsp)
  45a38f:      	movq	0x110(%rsp), %rax
  45a397:      	movq	0xa0(%rsp), %rcx
  45a39f:      	addq	%rcx, %rax
  45a3a2:      	addq	$0x120, %rax            # imm = 0x120
  45a3a8:      	movq	%rax, 0xe0(%rsp)
  45a3b0:      	leaq	0xa8131(%rip), %rdi     # 0x5024e8 <anon.41ae671dfb6753abe64938569cb21b0d.69.llvm.14327295078151422005+0x248>
  45a3b7:      	callq	*0xaa123(%rip)          # 0x5044e0 <writev+0x5044e0>
  45a3bd:      	jmp	0x45ac21 <vize_l4::lang::tsrx::dom::module+0x2cf1>
  45a3c2:      	leaq	0xa811f(%rip), %rdi     # 0x5024e8 <anon.41ae671dfb6753abe64938569cb21b0d.69.llvm.14327295078151422005+0x248>
  45a3c9:      	callq	*0xaa111(%rip)          # 0x5044e0 <writev+0x5044e0>
  45a3cf:      	jmp	0x45ac21 <vize_l4::lang::tsrx::dom::module+0x2cf1>
  45a3d4:      	callq	*0xaa17e(%rip)          # 0x504558 <writev+0x504558>
  45a3da:      	testq	%rax, %rax
  45a3dd:      	je	0x45ac14 <vize_l4::lang::tsrx::dom::module+0x2ce4>
  45a3e3:      	movq	0x10(%rsp), %r9
  45a3e8:      	movq	%rdx, %r8
  45a3eb:      	jmp	0x459251 <vize_l4::lang::tsrx::dom::module+0x1321>
  45a3f0:      	leaq	0x120(%rsp), %rdi
  45a3f8:      	callq	*0xaa102(%rip)          # 0x504500 <writev+0x504500>
  45a3fe:      	movzbl	0x137(%rsp), %eax
  45a406:      	jmp	0x459a1e <vize_l4::lang::tsrx::dom::module+0x1aee>
  45a40b:      	leaq	0x120(%rsp), %rdi
  45a413:      	callq	*0xaa0e7(%rip)          # 0x504500 <writev+0x504500>
  45a419:      	movzbl	0x137(%rsp), %eax
  45a421:      	cmpb	$-0x28, %al
  45a423:      	je	0x45a375 <vize_l4::lang::tsrx::dom::module+0x2445>
  45a429:      	leaq	0x120(%rsp), %rax
  45a431:      	movabsq	$0xa3b226575762220, %rcx # imm = 0xA3B226575762220
  45a43b:      	movq	%rcx, 0x7(%rax,%rbx)
  45a440:      	movabsq	$0x206d6f7266207d20, %rcx # imm = 0x206D6F7266207D20
  45a44a:      	movq	%rcx, (%rax,%rbx)
  45a44e:      	addq	$0xf, %rbx
  45a452:      	movzbl	0x137(%rsp), %eax
  45a45a:      	cmpl	$0xd8, %eax
  45a45f:      	je	0x45a49f <vize_l4::lang::tsrx::dom::module+0x256f>
  45a461:      	cmpl	$0xd9, %eax
  45a466:      	jne	0x45a4a9 <vize_l4::lang::tsrx::dom::module+0x2579>
  45a468:      	testq	%rbx, %rbx
  45a46b:      	je	0x45a4bd <vize_l4::lang::tsrx::dom::module+0x258d>
  45a46d:      	movq	0x120(%rsp), %rdi
  45a475:      	movq	0x128(%rsp), %rsi
  45a47d:      	cmpq	%rsi, %rbx
  45a480:      	jae	0x45a4bb <vize_l4::lang::tsrx::dom::module+0x258b>
  45a482:      	cmpb	$-0x41, (%rdi,%rbx)
  45a486:      	jg	0x45a4bd <vize_l4::lang::tsrx::dom::module+0x258d>
  45a488:      	leaq	0x85ce9(%rip), %r8      # 0x4e0178 <anon.928d618a8589666aeca0644d4496e156.1.llvm.15439011556924753327>
  45a48f:      	xorl	%edx, %edx
  45a491:      	movq	%rbx, %rcx
  45a494:      	callq	*0xaa05e(%rip)          # 0x5044f8 <writev+0x5044f8>
  45a49a:      	jmp	0x45ac21 <vize_l4::lang::tsrx::dom::module+0x2cf1>
  45a49f:      	movq	%rbx, 0x128(%rsp)
  45a4a7:      	jmp	0x45a4d7 <vize_l4::lang::tsrx::dom::module+0x25a7>
  45a4a9:      	cmpq	$0x18, %rbx
  45a4ad:      	jae	0x45a4d7 <vize_l4::lang::tsrx::dom::module+0x25a7>
  45a4af:      	orb	$-0x40, %bl
  45a4b2:      	movb	%bl, 0x137(%rsp)
  45a4b9:      	jmp	0x45a4d7 <vize_l4::lang::tsrx::dom::module+0x25a7>
  45a4bb:      	jne	0x45a488 <vize_l4::lang::tsrx::dom::module+0x2558>
  45a4bd:      	movq	%rbx, 0x128(%rsp)
  45a4c5:      	movabsq	$-0x2700000000000000, %rax # imm = 0xD900000000000000
  45a4cf:      	movq	%rax, 0x130(%rsp)
  45a4d7:      	movq	0xc0(%rsp), %rbx
  45a4df:      	movq	0x118(%rsp), %rax
  45a4e7:      	cmpq	%rbx, %rax
  45a4ea:      	cmovbq	%rax, %rbx
  45a4ee:      	testq	%rbx, %rbx
  45a4f1:      	je	0x45a793 <vize_l4::lang::tsrx::dom::module+0x2863>
  45a4f7:      	movq	0xb8(%rsp), %rbp
  45a4ff:      	addq	$0x48, %rbp
  45a503:      	nopw	%cs:(%rax,%rax)
  45a510:      	movl	0x50(%r12), %r14d
  45a515:      	cmpl	%r14d, %r13d
  45a518:      	seta	%al
  45a51b:      	cmpq	%r14, 0x10(%rsp)
  45a520:      	setb	%cl
  45a523:      	orb	%al, %cl
  45a525:      	jne	0x45a570 <vize_l4::lang::tsrx::dom::module+0x2640>
  45a527:      	movl	%r13d, %r13d
  45a52a:      	cmpq	%r13, 0x10(%rsp)
  45a52f:      	je	0x45a560 <vize_l4::lang::tsrx::dom::module+0x2630>
  45a531:      	testq	%r13, %r13
  45a534:      	je	0x45a542 <vize_l4::lang::tsrx::dom::module+0x2612>
  45a536:      	movq	0x18(%rsp), %rax
  45a53b:      	cmpb	$-0x41, (%rax,%r13)
  45a540:      	jle	0x45a570 <vize_l4::lang::tsrx::dom::module+0x2640>
  45a542:      	cmpq	%r14, 0x10(%rsp)
  45a547:      	je	0x45a560 <vize_l4::lang::tsrx::dom::module+0x2630>
  45a549:      	movq	0x18(%rsp), %rax
  45a54e:      	cmpb	$-0x41, (%rax,%r14)
  45a553:      	jle	0x45a570 <vize_l4::lang::tsrx::dom::module+0x2640>
  45a555:      	nopw	%cs:(%rax,%rax)
  45a560:      	cmpl	%r13d, %r14d
  45a563:      	jne	0x45a589 <vize_l4::lang::tsrx::dom::module+0x2659>
  45a565:      	nopw	%cs:(%rax,%rax)
  45a570:      	movzbl	0x17(%rbp), %eax
  45a574:      	cmpb	$-0x29, %al
  45a576:      	jbe	0x45a690 <vize_l4::lang::tsrx::dom::module+0x2760>
  45a57c:      	movq	(%rbp), %rax
  45a580:      	movq	0x8(%rbp), %r10
  45a584:      	jmp	0x45a6a6 <vize_l4::lang::tsrx::dom::module+0x2776>
  45a589:      	subq	%r13, %r14
  45a58c:      	movq	0x128(%rsp), %rcx
  45a594:      	movzbl	0x137(%rsp), %eax
  45a59c:      	leaq	-0xc0(%rax), %r15
  45a5a3:      	cmpq	$0x18, %r15
  45a5a7:      	movl	$0x18, %edx
  45a5ac:      	cmovaeq	%rdx, %r15
  45a5b0:      	cmpq	$0xd8, %rax
  45a5b6:      	cmovaeq	%rcx, %r15
  45a5ba:      	cmpq	$0xd9, %rax
  45a5c0:      	je	0x45a5d8 <vize_l4::lang::tsrx::dom::module+0x26a8>
  45a5c2:      	movl	$0x18, %ecx
  45a5c7:      	cmpb	$-0x28, %al
  45a5c9:      	je	0x45a761 <vize_l4::lang::tsrx::dom::module+0x2831>
  45a5cf:      	leaq	(%r15,%r14), %rdx
  45a5d3:      	cmpq	%rcx, %rdx
  45a5d6:      	jbe	0x45a5f8 <vize_l4::lang::tsrx::dom::module+0x26c8>
  45a5d8:      	leaq	0x120(%rsp), %rdi
  45a5e0:      	movq	%r14, %rsi
  45a5e3:      	callq	0x453c00 <<compact_str::repr::Repr>::reserve>
  45a5e8:      	testb	%al, %al
  45a5ea:      	jne	0x45a86d <vize_l4::lang::tsrx::dom::module+0x293d>
  45a5f0:      	movzbl	0x137(%rsp), %eax
  45a5f8:      	cmpb	$-0x27, %al
  45a5fa:      	je	0x45a736 <vize_l4::lang::tsrx::dom::module+0x2806>
  45a600:      	leaq	0x120(%rsp), %rdi
  45a608:      	cmpb	$-0x28, %al
  45a60a:      	jne	0x45a614 <vize_l4::lang::tsrx::dom::module+0x26e4>
  45a60c:      	movq	0x120(%rsp), %rdi
  45a614:      	addq	0x18(%rsp), %r13
  45a619:      	addq	%r15, %rdi
  45a61c:      	movq	%r13, %rsi
  45a61f:      	movq	%r14, %rdx
  45a622:      	callq	*0xa9d90(%rip)          # 0x5043b8 <writev+0x5043b8>
  45a628:      	addq	%r14, %r15
  45a62b:      	movzbl	0x137(%rsp), %eax
  45a633:      	cmpl	$0xd8, %eax
  45a638:      	je	0x45a677 <vize_l4::lang::tsrx::dom::module+0x2747>
  45a63a:      	cmpl	$0xd9, %eax
  45a63f:      	jne	0x45a6ea <vize_l4::lang::tsrx::dom::module+0x27ba>
  45a645:      	testq	%r15, %r15
  45a648:      	je	0x45a70b <vize_l4::lang::tsrx::dom::module+0x27db>
  45a64e:      	movq	0x120(%rsp), %rdi
  45a656:      	movq	0x128(%rsp), %rsi
  45a65e:      	cmpq	%rsi, %r15
  45a661:      	jae	0x45a705 <vize_l4::lang::tsrx::dom::module+0x27d5>
  45a667:      	cmpb	$-0x41, (%rdi,%r15)
  45a66c:      	jg	0x45a70b <vize_l4::lang::tsrx::dom::module+0x27db>
  45a672:      	jmp	0x45ac00 <vize_l4::lang::tsrx::dom::module+0x2cd0>
  45a677:      	movq	%r15, 0x128(%rsp)
  45a67f:      	movzbl	0x17(%rbp), %eax
  45a683:      	cmpb	$-0x29, %al
  45a685:      	ja	0x45a57c <vize_l4::lang::tsrx::dom::module+0x264c>
  45a68b:      	nopl	(%rax,%rax)
  45a690:      	addb	$0x40, %al
  45a692:      	movzbl	%al, %eax
  45a695:      	cmpb	$0x18, %al
  45a697:      	movl	$0x18, %ecx
  45a69c:      	cmovael	%ecx, %eax
  45a69f:      	movzbl	%al, %r10d
  45a6a3:      	movq	%rbp, %rax
  45a6a6:      	movq	-0x40(%rbp), %r8
  45a6aa:      	movq	-0x38(%rbp), %r9
  45a6ae:      	leaq	0x120(%rsp), %rdi
  45a6b6:      	movq	0x18(%rsp), %rsi
  45a6bb:      	movq	0x10(%rsp), %rdx
  45a6c0:      	movq	%r12, %rcx
  45a6c3:      	pushq	%r10
  45a6c5:      	pushq	%rax
  45a6c6:      	callq	0x453f30 <vize_l4::lang::tsrx::dom::definition>
  45a6cb:      	addq	$0x10, %rsp
  45a6cf:      	movl	0x54(%r12), %r13d
  45a6d4:      	addq	$0x60, %rbp
  45a6d8:      	addq	$0x78, %r12
  45a6dc:      	decq	%rbx
  45a6df:      	jne	0x45a510 <vize_l4::lang::tsrx::dom::module+0x25e0>
  45a6e5:      	jmp	0x45a78f <vize_l4::lang::tsrx::dom::module+0x285f>
  45a6ea:      	cmpq	$0x18, %r15
  45a6ee:      	jae	0x45a570 <vize_l4::lang::tsrx::dom::module+0x2640>
  45a6f4:      	orb	$-0x40, %r15b
  45a6f8:      	movb	%r15b, 0x137(%rsp)
  45a700:      	jmp	0x45a570 <vize_l4::lang::tsrx::dom::module+0x2640>
  45a705:      	jne	0x45ac00 <vize_l4::lang::tsrx::dom::module+0x2cd0>
  45a70b:      	movq	%r15, 0x128(%rsp)
  45a713:      	movabsq	$-0x2700000000000000, %rax # imm = 0xD900000000000000
  45a71d:      	movq	%rax, 0x130(%rsp)
  45a725:      	movzbl	0x17(%rbp), %eax
  45a729:      	cmpb	$-0x29, %al
  45a72b:      	ja	0x45a57c <vize_l4::lang::tsrx::dom::module+0x264c>
  45a731:      	jmp	0x45a690 <vize_l4::lang::tsrx::dom::module+0x2760>
  45a736:      	leaq	0x120(%rsp), %rdi
  45a73e:      	callq	*0xa9dbc(%rip)          # 0x504500 <writev+0x504500>
  45a744:      	movzbl	0x137(%rsp), %eax
  45a74c:      	leaq	0x120(%rsp), %rdi
  45a754:      	cmpb	$-0x28, %al
  45a756:      	je	0x45a60c <vize_l4::lang::tsrx::dom::module+0x26dc>
  45a75c:      	jmp	0x45a614 <vize_l4::lang::tsrx::dom::module+0x26e4>
  45a761:      	movq	0x130(%rsp), %rax
  45a769:      	movq	%rax, %rcx
  45a76c:      	movabsq	$0xffffffffffffff, %rdx # imm = 0xFFFFFFFFFFFFFF
  45a776:      	andq	%rdx, %rcx
  45a779:      	shrq	$0x38, %rax
  45a77d:      	leaq	(%r15,%r14), %rdx
  45a781:      	cmpq	%rcx, %rdx
  45a784:      	ja	0x45a5d8 <vize_l4::lang::tsrx::dom::module+0x26a8>
  45a78a:      	jmp	0x45a5f8 <vize_l4::lang::tsrx::dom::module+0x26c8>
  45a78f:      	movq	%r13, (%rsp)
  45a793:      	cmpl	0x10(%rsp), %r13d
  45a798:      	ja	0x45a9c0 <vize_l4::lang::tsrx::dom::module+0x2a90>
  45a79e:      	movq	0x10(%rsp), %rax
  45a7a3:      	movl	%eax, %ebx
  45a7a5:      	cmpq	(%rsp), %rax
  45a7a9:      	je	0x45a7da <vize_l4::lang::tsrx::dom::module+0x28aa>
  45a7ab:      	testl	%r13d, %r13d
  45a7ae:      	je	0x45a7c3 <vize_l4::lang::tsrx::dom::module+0x2893>
  45a7b0:      	movq	0x18(%rsp), %rax
  45a7b5:      	movq	(%rsp), %rcx
  45a7b9:      	cmpb	$-0x41, (%rax,%rcx)
  45a7bd:      	jle	0x45a9c0 <vize_l4::lang::tsrx::dom::module+0x2a90>
  45a7c3:      	shrq	$0x20, 0x10(%rsp)
  45a7c9:      	je	0x45a7da <vize_l4::lang::tsrx::dom::module+0x28aa>
  45a7cb:      	movq	0x18(%rsp), %rax
  45a7d0:      	cmpb	$-0x40, (%rax,%rbx)
  45a7d4:      	jl	0x45a9c0 <vize_l4::lang::tsrx::dom::module+0x2a90>
  45a7da:      	subq	(%rsp), %rbx
  45a7de:      	je	0x45a9c0 <vize_l4::lang::tsrx::dom::module+0x2a90>
  45a7e4:      	movq	0x128(%rsp), %rdx
  45a7ec:      	movzbl	0x137(%rsp), %eax
  45a7f4:      	leaq	-0xc0(%rax), %r14
  45a7fb:      	cmpq	$0x18, %r14
  45a7ff:      	movl	$0x18, %ecx
  45a804:      	cmovaeq	%rcx, %r14
  45a808:      	cmpq	$0xd8, %rax
  45a80e:      	cmovaeq	%rdx, %r14
  45a812:      	cmpq	$0xd9, %rax
  45a818:      	je	0x45a82b <vize_l4::lang::tsrx::dom::module+0x28fb>
  45a81a:      	leaq	(%r14,%rbx), %rdx
  45a81e:      	cmpb	$-0x28, %al
  45a820:      	je	0x45ab79 <vize_l4::lang::tsrx::dom::module+0x2c49>
  45a826:      	cmpq	%rcx, %rdx
  45a829:      	jbe	0x45a847 <vize_l4::lang::tsrx::dom::module+0x2917>
  45a82b:      	leaq	0x120(%rsp), %rdi
  45a833:      	movq	%rbx, %rsi
  45a836:      	callq	0x453c00 <<compact_str::repr::Repr>::reserve>
  45a83b:      	testb	%al, %al
  45a83d:      	jne	0x45a86d <vize_l4::lang::tsrx::dom::module+0x293d>
  45a83f:      	movzbl	0x137(%rsp), %eax
  45a847:      	cmpb	$-0x27, %al
  45a849:      	je	0x45a938 <vize_l4::lang::tsrx::dom::module+0x2a08>
  45a84f:      	movq	(%rsp), %rcx
  45a853:      	addq	%rcx, 0x18(%rsp)
  45a858:      	cmpb	$-0x28, %al
  45a85a:      	jne	0x45a95f <vize_l4::lang::tsrx::dom::module+0x2a2f>
  45a860:      	movq	0x120(%rsp), %rdi
  45a868:      	jmp	0x45a967 <vize_l4::lang::tsrx::dom::module+0x2a37>
  45a86d:      	leaq	0xa7c74(%rip), %rdi     # 0x5024e8 <anon.41ae671dfb6753abe64938569cb21b0d.69.llvm.14327295078151422005+0x248>
  45a874:      	callq	*0xa9c66(%rip)          # 0x5044e0 <writev+0x5044e0>
  45a87a:      	jmp	0x45ac21 <vize_l4::lang::tsrx::dom::module+0x2cf1>
  45a87f:      	movq	0x130(%rsp), %rax
  45a887:      	movabsq	$0xffffffffffffff, %rdx # imm = 0xFFFFFFFFFFFFFF
  45a891:      	andq	%rax, %rdx
  45a894:      	shrq	$0x38, %rax
  45a898:      	cmpq	%rdx, %rcx
  45a89b:      	ja	0x4599f4 <vize_l4::lang::tsrx::dom::module+0x1ac4>
  45a8a1:      	jmp	0x459a16 <vize_l4::lang::tsrx::dom::module+0x1ae6>
  45a8a6:      	movq	0x130(%rsp), %rax
  45a8ae:      	movq	%rax, %rcx
  45a8b1:      	movabsq	$0xffffffffffffff, %rsi # imm = 0xFFFFFFFFFFFFFF
  45a8bb:      	andq	%rsi, %rcx
  45a8be:      	shrq	$0x38, %rax
  45a8c2:      	cmpq	%rcx, %rdx
  45a8c5:      	ja	0x45a343 <vize_l4::lang::tsrx::dom::module+0x2413>
  45a8cb:      	jmp	0x45a365 <vize_l4::lang::tsrx::dom::module+0x2435>
  45a8d0:      	leaq	0x120(%rsp), %rdi
  45a8d8:      	callq	*0xa9c22(%rip)          # 0x504500 <writev+0x504500>
  45a8de:      	movzbl	0x137(%rsp), %eax
  45a8e6:      	cmpb	$-0x28, %al
  45a8e8:      	je	0x459b86 <vize_l4::lang::tsrx::dom::module+0x1c56>
  45a8ee:      	jmp	0x459b8e <vize_l4::lang::tsrx::dom::module+0x1c5e>
  45a8f3:      	movq	0x390(%rsp), %rdi
  45a8fb:      	callq	*0xa9aa7(%rip)          # 0x5043a8 <writev+0x5043a8>
  45a901:      	cmpb	$-0x28, %bl
  45a904:      	jne	0x4593bb <vize_l4::lang::tsrx::dom::module+0x148b>
  45a90a:      	movq	0x3a8(%rsp), %rdi
  45a912:      	callq	*0xa9a90(%rip)          # 0x5043a8 <writev+0x5043a8>
  45a918:      	jmp	0x4593bb <vize_l4::lang::tsrx::dom::module+0x148b>
  45a91d:      	leaq	0x120(%rsp), %rdi
  45a925:      	callq	*0xa9bd5(%rip)          # 0x504500 <writev+0x504500>
  45a92b:      	movzbl	0x137(%rsp), %eax
  45a933:      	jmp	0x45992c <vize_l4::lang::tsrx::dom::module+0x19fc>
  45a938:      	leaq	0x120(%rsp), %rdi
  45a940:      	callq	*0xa9bba(%rip)          # 0x504500 <writev+0x504500>
  45a946:      	movzbl	0x137(%rsp), %eax
  45a94e:      	movq	(%rsp), %rcx
  45a952:      	addq	%rcx, 0x18(%rsp)
  45a957:      	cmpb	$-0x28, %al
  45a959:      	je	0x45a860 <vize_l4::lang::tsrx::dom::module+0x2930>
  45a95f:      	leaq	0x120(%rsp), %rdi
  45a967:      	addq	%r14, %rdi
  45a96a:      	movq	0x18(%rsp), %rsi
  45a96f:      	movq	%rbx, %rdx
  45a972:      	callq	*0xa9a40(%rip)          # 0x5043b8 <writev+0x5043b8>
  45a978:      	addq	%rbx, %r14
  45a97b:      	movzbl	0x137(%rsp), %eax
  45a983:      	cmpl	$0xd8, %eax
  45a988:      	je	0x45a9a4 <vize_l4::lang::tsrx::dom::module+0x2a74>
  45a98a:      	cmpl	$0xd9, %eax
  45a98f:      	jne	0x45a9ae <vize_l4::lang::tsrx::dom::module+0x2a7e>
  45a991:      	leaq	0x120(%rsp), %rdi
  45a999:      	movq	%r14, %rsi
  45a99c:      	callq	*0xa9bbe(%rip)          # 0x504560 <writev+0x504560>
  45a9a2:      	jmp	0x45a9c0 <vize_l4::lang::tsrx::dom::module+0x2a90>
  45a9a4:      	movq	%r14, 0x128(%rsp)
  45a9ac:      	jmp	0x45a9c0 <vize_l4::lang::tsrx::dom::module+0x2a90>
  45a9ae:      	cmpq	$0x18, %r14
  45a9b2:      	jae	0x45a9c0 <vize_l4::lang::tsrx::dom::module+0x2a90>
  45a9b4:      	orb	$-0x40, %r14b
  45a9b8:      	movb	%r14b, 0x137(%rsp)
  45a9c0:      	movq	0x130(%rsp), %rax
  45a9c8:      	movq	0x20(%rsp), %rcx
  45a9cd:      	movq	%rax, 0x18(%rcx)
  45a9d1:      	movq	0x120(%rsp), %rax
  45a9d9:      	movq	%rax, 0x8(%rcx)
  45a9dd:      	movq	0x128(%rsp), %rax
  45a9e5:      	movq	%rax, 0x10(%rcx)
  45a9e9:      	movq	$0x0, (%rcx)
  45a9f0:      	cmpq	$0x0, 0x270(%rsp)
  45a9f9:      	je	0x45aa09 <vize_l4::lang::tsrx::dom::module+0x2ad9>
  45a9fb:      	movq	0x278(%rsp), %rdi
  45aa03:      	callq	*0xa999f(%rip)          # 0x5043a8 <writev+0x5043a8>
  45aa09:      	movq	0xc0(%rsp), %rbx
  45aa11:      	testq	%rbx, %rbx
  45aa14:      	je	0x45aa7b <vize_l4::lang::tsrx::dom::module+0x2b4b>
  45aa16:      	movq	0xb8(%rsp), %r14
  45aa1e:      	movq	0xa9983(%rip), %r15     # 0x5043a8 <writev+0x5043a8>
  45aa25:      	nopw	%cs:(%rax,%rax)
  45aa30:      	cmpq	$0x0, (%r14)
  45aa34:      	je	0x45aa3d <vize_l4::lang::tsrx::dom::module+0x2b0d>
  45aa36:      	movq	0x8(%r14), %rdi
  45aa3a:      	callq	*%r15
  45aa3d:      	cmpq	$0x0, 0x18(%r14)
  45aa42:      	je	0x45aa4b <vize_l4::lang::tsrx::dom::module+0x2b1b>
  45aa44:      	movq	0x20(%r14), %rdi
  45aa48:      	callq	*%r15
  45aa4b:      	cmpq	$0x0, 0x30(%r14)
  45aa50:      	je	0x45aa59 <vize_l4::lang::tsrx::dom::module+0x2b29>
  45aa52:      	movq	0x38(%r14), %rdi
  45aa56:      	callq	*%r15
  45aa59:      	cmpb	$-0x28, 0x5f(%r14)
  45aa5e:      	je	0x45aa6b <vize_l4::lang::tsrx::dom::module+0x2b3b>
  45aa60:      	addq	$0x60, %r14
  45aa64:      	decq	%rbx
  45aa67:      	jne	0x45aa30 <vize_l4::lang::tsrx::dom::module+0x2b00>
  45aa69:      	jmp	0x45aa7b <vize_l4::lang::tsrx::dom::module+0x2b4b>
  45aa6b:      	movq	0x48(%r14), %rdi
  45aa6f:      	callq	*%r15
  45aa72:      	addq	$0x60, %r14
  45aa76:      	decq	%rbx
  45aa79:      	jne	0x45aa30 <vize_l4::lang::tsrx::dom::module+0x2b00>
  45aa7b:      	cmpq	$0x0, 0xb0(%rsp)
  45aa84:      	je	0x45aa94 <vize_l4::lang::tsrx::dom::module+0x2b64>
  45aa86:      	movq	0xb8(%rsp), %rdi
  45aa8e:      	callq	*0xa9914(%rip)          # 0x5043a8 <writev+0x5043a8>
  45aa94:      	movq	0x248(%rsp), %rbx
  45aa9c:      	movq	0x250(%rsp), %r14
  45aaa4:      	testq	%r14, %r14
  45aaa7:      	je	0x45ab07 <vize_l4::lang::tsrx::dom::module+0x2bd7>
  45aaa9:      	decq	0x8(%rsp)
  45aaae:      	movl	$0x1, %r15d
  45aab4:      	movq	0xa98ed(%rip), %r12     # 0x5043a8 <writev+0x5043a8>
  45aabb:      	movq	%rbx, %r13
  45aabe:      	jmp	0x45aadd <vize_l4::lang::tsrx::dom::module+0x2bad>
  45aac0:      	movl	$0x10, %ecx
  45aac5:      	cmpq	$0x0, 0x8(%r13)
  45aaca:      	je	0x45aad4 <vize_l4::lang::tsrx::dom::module+0x2ba4>
  45aacc:      	movq	(%r13,%rcx), %rdi
  45aad1:      	callq	*%r12
  45aad4:      	addq	$0x78, %r13
  45aad8:      	decq	%r14
  45aadb:      	je	0x45ab07 <vize_l4::lang::tsrx::dom::module+0x2bd7>
  45aadd:      	movq	(%r13), %rax
  45aae1:      	movq	%rax, %rcx
  45aae4:      	xorq	0x8(%rsp), %rcx
  45aae9:      	testq	%rax, %rax
  45aaec:      	cmovnsq	%r15, %rcx
  45aaf0:      	testq	%rcx, %rcx
  45aaf3:      	je	0x45aad4 <vize_l4::lang::tsrx::dom::module+0x2ba4>
  45aaf5:      	cmpq	$0x1, %rcx
  45aaf9:      	jne	0x45aac0 <vize_l4::lang::tsrx::dom::module+0x2b90>
  45aafb:      	movl	$0x8, %ecx
  45ab00:      	testq	%rax, %rax
  45ab03:      	jne	0x45aacc <vize_l4::lang::tsrx::dom::module+0x2b9c>
  45ab05:      	jmp	0x45aad4 <vize_l4::lang::tsrx::dom::module+0x2ba4>
  45ab07:      	cmpq	$0x0, 0x240(%rsp)
  45ab10:      	je	0x45ab1b <vize_l4::lang::tsrx::dom::module+0x2beb>
  45ab12:      	movq	%rbx, %rdi
  45ab15:      	callq	*0xa988d(%rip)          # 0x5043a8 <writev+0x5043a8>
  45ab1b:      	movq	0x20(%rsp), %rax
  45ab20:      	addq	$0x738, %rsp            # imm = 0x738
  45ab27:      	popq	%rbx
  45ab28:      	popq	%r12
  45ab2a:      	popq	%r13
  45ab2c:      	popq	%r14
  45ab2e:      	popq	%r15
  45ab30:      	popq	%rbp
  45ab31:      	retq
  45ab32:      	movq	0x130(%rsp), %rax
  45ab3a:      	movabsq	$0xffffffffffffff, %rcx # imm = 0xFFFFFFFFFFFFFF
  45ab44:      	andq	%rax, %rcx
  45ab47:      	shrq	$0x38, %rax
  45ab4b:      	cmpq	%rcx, %rdx
  45ab4e:      	ja	0x459b58 <vize_l4::lang::tsrx::dom::module+0x1c28>
  45ab54:      	jmp	0x459b7a <vize_l4::lang::tsrx::dom::module+0x1c4a>
  45ab59:      	movabsq	$0xffffffffffffff, %rax # imm = 0xFFFFFFFFFFFFFF
  45ab63:      	andq	%rax, %r8
  45ab66:      	movb	$-0x28, %al
  45ab68:      	movq	%r8, %rcx
  45ab6b:      	cmpq	%rcx, %rsi
  45ab6e:      	ja	0x459903 <vize_l4::lang::tsrx::dom::module+0x19d3>
  45ab74:      	jmp	0x45992c <vize_l4::lang::tsrx::dom::module+0x19fc>
  45ab79:      	movq	0x130(%rsp), %rax
  45ab81:      	movabsq	$0xffffffffffffff, %rcx # imm = 0xFFFFFFFFFFFFFF
  45ab8b:      	andq	%rax, %rcx
  45ab8e:      	shrq	$0x38, %rax
  45ab92:      	cmpq	%rcx, %rdx
  45ab95:      	ja	0x45a82b <vize_l4::lang::tsrx::dom::module+0x28fb>
  45ab9b:      	jmp	0x45a847 <vize_l4::lang::tsrx::dom::module+0x2917>
  45aba0:      	movq	%rax, 0x28(%rsp)
  45aba5:      	movq	0x8(%rsp), %rax
  45abaa:      	movq	%rax, 0xc8(%rsp)
  45abb2:      	movq	0x110(%rsp), %rax
  45abba:      	movq	0xa0(%rsp), %rcx
  45abc2:      	addq	%rcx, %rax
  45abc5:      	addq	$0x120, %rax            # imm = 0x120
  45abcb:      	movq	%rax, 0xe0(%rsp)
  45abd3:      	leaq	0x8559e(%rip), %r8      # 0x4e0178 <anon.928d618a8589666aeca0644d4496e156.1.llvm.15439011556924753327>
  45abda:      	movq	0x28(%rsp), %rdi
  45abdf:      	xorl	%edx, %edx
  45abe1:      	movq	%r15, %rcx
  45abe4:      	callq	*0xa990e(%rip)          # 0x5044f8 <writev+0x5044f8>
  45abea:      	jmp	0x45ac21 <vize_l4::lang::tsrx::dom::module+0x2cf1>
  45abec:      	leaq	0x85585(%rip), %r8      # 0x4e0178 <anon.928d618a8589666aeca0644d4496e156.1.llvm.15439011556924753327>
  45abf3:      	xorl	%edx, %edx
  45abf5:      	movq	%r14, %rcx
  45abf8:      	callq	*0xa98fa(%rip)          # 0x5044f8 <writev+0x5044f8>
  45abfe:      	jmp	0x45ac21 <vize_l4::lang::tsrx::dom::module+0x2cf1>
  45ac00:      	leaq	0x85571(%rip), %r8      # 0x4e0178 <anon.928d618a8589666aeca0644d4496e156.1.llvm.15439011556924753327>
  45ac07:      	xorl	%edx, %edx
  45ac09:      	movq	%r15, %rcx
  45ac0c:      	callq	*0xa98e6(%rip)          # 0x5044f8 <writev+0x5044f8>
  45ac12:      	jmp	0x45ac21 <vize_l4::lang::tsrx::dom::module+0x2cf1>
  45ac14:      	leaq	0xa78e5(%rip), %rdi     # 0x502500 <anon.41ae671dfb6753abe64938569cb21b0d.69.llvm.14327295078151422005+0x260>
  45ac1b:      	callq	*0xa98bf(%rip)          # 0x5044e0 <writev+0x5044e0>
  45ac21:      	ud2
  45ac23:      	movq	%rax, %r13
  45ac26:      	jmp	0x45ae07 <vize_l4::lang::tsrx::dom::module+0x2ed7>
  45ac2b:      	movq	%rax, %r13
  45ac2e:      	movb	$0x1, %bl
  45ac30:      	jmp	0x45afdf <vize_l4::lang::tsrx::dom::module+0x30af>
  45ac35:      	movq	%rax, %r13
  45ac38:      	jmp	0x45ada0 <vize_l4::lang::tsrx::dom::module+0x2e70>
  45ac3d:      	movq	%rax, %r13
  45ac40:      	leaq	0x5d0(%rsp), %rdi
  45ac48:      	callq	0x4504f0 <core::ptr::drop_glue::<vize_l4::targets::dom::artifact::options::BindingTable>>
  45ac4d:      	jmp	0x45b017 <vize_l4::lang::tsrx::dom::module+0x30e7>
  45ac52:      	movq	%rax, %r13
  45ac55:      	movb	$0x1, %bl
  45ac57:      	jmp	0x45aff9 <vize_l4::lang::tsrx::dom::module+0x30c9>
  45ac5c:      	movq	%rax, %r13
  45ac5f:      	jmp	0x45ae36 <vize_l4::lang::tsrx::dom::module+0x2f06>
  45ac64:      	jmp	0x45af8c <vize_l4::lang::tsrx::dom::module+0x305c>
  45ac69:      	jmp	0x45af8c <vize_l4::lang::tsrx::dom::module+0x305c>
  45ac6e:      	movq	%rax, %r13
  45ac71:      	jmp	0x45b024 <vize_l4::lang::tsrx::dom::module+0x30f4>
  45ac76:      	movq	%rax, %r13
  45ac79:      	jmp	0x45b031 <vize_l4::lang::tsrx::dom::module+0x3101>
  45ac7e:      	movq	%rax, %r13
  45ac81:      	leaq	0x240(%rsp), %rdi
  45ac89:      	callq	0x44fa40 <core::ptr::drop_glue::<alloc::vec::Vec<vize_l4::lang::tsrx::component::Component>>>
  45ac8e:      	jmp	0x45ad1a <vize_l4::lang::tsrx::dom::module+0x2dea>
  45ac93:      	movq	%r13, %rcx
  45ac96:      	movq	%rax, %r13
  45ac99:      	movq	%r15, 0xc8(%rsp)
  45aca1:      	leaq	(%rcx,%rbp), %rax
  45aca5:      	addq	$0x120, %rax            # imm = 0x120
  45acab:      	movq	%rax, 0xe0(%rsp)
  45acb3:      	leaq	0x40(%rsp), %rdi
  45acb8:      	callq	0x44ff30 <core::ptr::drop_glue::<vize_l0::diag::Diagnostic>>
  45acbd:      	jmp	0x45ae68 <vize_l4::lang::tsrx::dom::module+0x2f38>
  45acc2:      	jmp	0x45af8c <vize_l4::lang::tsrx::dom::module+0x305c>
  45acc7:      	movq	%rax, %r13
  45acca:      	cmpq	$0x0, 0x270(%rsp)
  45acd3:      	jne	0x45afa8 <vize_l4::lang::tsrx::dom::module+0x3078>
  45acd9:      	jmp	0x45b031 <vize_l4::lang::tsrx::dom::module+0x3101>
  45acde:      	jmp	0x45afd3 <vize_l4::lang::tsrx::dom::module+0x30a3>
  45ace3:      	movq	%r13, %rcx
  45ace6:      	movq	%rax, %r13
  45ace9:      	movq	%r12, 0xc8(%rsp)
  45acf1:      	leaq	(%rcx,%rbp), %rax
  45acf5:      	addq	$0x120, %rax            # imm = 0x120
  45acfb:      	movq	%rax, 0xe0(%rsp)
  45ad03:      	leaq	0x270(%rsp), %rdi
  45ad0b:      	callq	0x450640 <core::ptr::drop_glue::<(vize_l4::lang::tsrx::names::Names, compact_str::CompactString)>>
  45ad10:      	xorl	%ebx, %ebx
  45ad12:      	jmp	0x45afdf <vize_l4::lang::tsrx::dom::module+0x30af>
  45ad17:      	movq	%rax, %r13
  45ad1a:      	movq	%r14, %rdi
  45ad1d:      	callq	0x4500d0 <core::ptr::drop_glue::<vize_l2::lang::tsrx::TsrxL2Templates>>
  45ad22:      	jmp	0x45af33 <vize_l4::lang::tsrx::dom::module+0x3003>
  45ad27:      	movq	%r13, %rcx
  45ad2a:      	movq	%rax, %r13
  45ad2d:      	movq	%r12, 0xc8(%rsp)
  45ad35:      	leaq	(%rcx,%rbp), %rax
  45ad39:      	addq	$0x120, %rax            # imm = 0x120
  45ad3f:      	movq	%rax, 0xe0(%rsp)
  45ad47:      	leaq	0x5d0(%rsp), %rdi
  45ad4f:      	callq	0x4504f0 <core::ptr::drop_glue::<vize_l4::targets::dom::artifact::options::BindingTable>>
  45ad54:      	jmp	0x45b024 <vize_l4::lang::tsrx::dom::module+0x30f4>
  45ad59:      	movq	%r13, %rcx
  45ad5c:      	movq	%rax, %r13
  45ad5f:      	movq	%r12, 0xc8(%rsp)
  45ad67:      	leaq	(%rcx,%rbp), %rax
  45ad6b:      	addq	$0x120, %rax            # imm = 0x120
  45ad71:      	movq	%rax, 0xe0(%rsp)
  45ad79:      	xorl	%ebx, %ebx
  45ad7b:      	jmp	0x45aff9 <vize_l4::lang::tsrx::dom::module+0x30c9>
  45ad80:      	movq	%r13, %rcx
  45ad83:      	movq	%rax, %r13
  45ad86:      	movq	%r15, 0xc8(%rsp)
  45ad8e:      	leaq	(%rcx,%rbp), %rax
  45ad92:      	addq	$0x120, %rax            # imm = 0x120
  45ad98:      	movq	%rax, 0xe0(%rsp)
  45ada0:      	movb	$0x1, %bl
  45ada2:      	jmp	0x45afec <vize_l4::lang::tsrx::dom::module+0x30bc>
  45ada7:      	movq	%r13, %rcx
  45adaa:      	movq	%rax, %r13
  45adad:      	movq	0x8(%rsp), %rax
  45adb2:      	movq	%rax, 0xc8(%rsp)
  45adba:      	leaq	(%rcx,%rbp), %rax
  45adbe:      	addq	$0x120, %rax            # imm = 0x120
  45adc4:      	movq	%rax, 0xe0(%rsp)
  45adcc:      	cmpq	$0x0, 0x620(%rsp)
  45add5:      	je	0x45ae07 <vize_l4::lang::tsrx::dom::module+0x2ed7>
  45add7:      	movq	%r12, %rdi
  45adda:      	callq	*0xa95c8(%rip)          # 0x5043a8 <writev+0x5043a8>
  45ade0:      	jmp	0x45ae07 <vize_l4::lang::tsrx::dom::module+0x2ed7>
  45ade2:      	movq	%r13, %rcx
  45ade5:      	movq	%rax, %r13
  45ade8:      	movq	0x8(%rsp), %rax
  45aded:      	movq	%rax, 0xc8(%rsp)
  45adf5:      	leaq	(%rcx,%rbp), %rax
  45adf9:      	addq	$0x120, %rax            # imm = 0x120
  45adff:      	movq	%rax, 0xe0(%rsp)
  45ae07:      	leaq	0x318(%rsp), %rdi
  45ae0f:      	callq	0x4502d0 <core::ptr::drop_glue::<vize_l4::lang::tsrx::names::Names>>
  45ae14:      	jmp	0x45ae36 <vize_l4::lang::tsrx::dom::module+0x2f06>
  45ae16:      	movq	%r13, %rcx
  45ae19:      	movq	%rax, %r13
  45ae1c:      	movq	%r12, 0xc8(%rsp)
  45ae24:      	leaq	(%rcx,%rbp), %rax
  45ae28:      	addq	$0x120, %rax            # imm = 0x120
  45ae2e:      	movq	%rax, 0xe0(%rsp)
  45ae36:      	leaq	0x120(%rsp), %rdi
  45ae3e:      	callq	0x44fcf0 <core::ptr::drop_glue::<vize_l2::artifact::L2TemplateParts>>
  45ae43:      	jmp	0x45b024 <vize_l4::lang::tsrx::dom::module+0x30f4>
  45ae48:      	movq	%r13, %rcx
  45ae4b:      	movq	%rax, %r13
  45ae4e:      	movq	%r15, 0xc8(%rsp)
  45ae56:      	leaq	(%rcx,%rbp), %rax
  45ae5a:      	addq	$0x120, %rax            # imm = 0x120
  45ae60:      	movq	%rax, 0xe0(%rsp)
  45ae68:      	movb	$0x1, %bl
  45ae6a:      	leaq	0x270(%rsp), %rdi
  45ae72:      	callq	0x450190 <core::ptr::drop_glue::<vize_l2::analysis::pass_facts::L2Analyses>>
  45ae77:      	jmp	0x45aff9 <vize_l4::lang::tsrx::dom::module+0x30c9>
  45ae7c:      	callq	*0xa95d6(%rip)          # 0x504458 <writev+0x504458>
  45ae82:      	movq	%rax, %r13
  45ae85:      	movq	0x8(%rsp), %rax
  45ae8a:      	movq	%rax, 0xc8(%rsp)
  45ae92:      	movq	0x110(%rsp), %rax
  45ae9a:      	movq	0xa0(%rsp), %rcx
  45aea2:      	addq	%rcx, %rax
  45aea5:      	addq	$0x120, %rax            # imm = 0x120
  45aeab:      	movq	%rax, 0xe0(%rsp)
  45aeb3:      	jmp	0x45afd6 <vize_l4::lang::tsrx::dom::module+0x30a6>
  45aeb8:      	movq	%rax, %r13
  45aebb:      	testq	%rbx, %rbx
  45aebe:      	je	0x45aed4 <vize_l4::lang::tsrx::dom::module+0x2fa4>
  45aec0:      	movq	%r15, %rdi
  45aec3:      	callq	0x4b3b30 <core::ptr::drop_glue::<vize_l2::lang::tsrx::TsrxRegion> (.llvm.4686039044667175906)>
  45aec8:      	addq	$0x120, %r15            # imm = 0x120
  45aecf:      	incq	%rbx
  45aed2:      	jne	0x45aec0 <vize_l4::lang::tsrx::dom::module+0x2f90>
  45aed4:      	cmpq	$0x0, 0x108(%rsp)
  45aedd:      	je	0x45b031 <vize_l4::lang::tsrx::dom::module+0x3101>
  45aee3:      	jmp	0x45af76 <vize_l4::lang::tsrx::dom::module+0x3046>
  45aee8:      	callq	*0xa956a(%rip)          # 0x504458 <writev+0x504458>
  45aeee:      	jmp	0x45af8c <vize_l4::lang::tsrx::dom::module+0x305c>
  45aef3:      	movq	%rax, %r13
  45aef6:      	testq	%r12, %r12
  45aef9:      	je	0x45af24 <vize_l4::lang::tsrx::dom::module+0x2ff4>
  45aefb:      	addq	$0x120, %r15            # imm = 0x120
  45af02:      	negq	%r12
  45af05:      	nopw	%cs:(%rax,%rax)
  45af10:      	movq	%r15, %rdi
  45af13:      	callq	0x477180 <core::ptr::drop_glue::<vize_l2::lang::tsrx::TsrxRegion> (.llvm.1780894709647978325)>
  45af18:      	addq	$0x120, %r15            # imm = 0x120
  45af1f:      	decq	%r12
  45af22:      	jne	0x45af10 <vize_l4::lang::tsrx::dom::module+0x2fe0>
  45af24:      	cmpq	$0x0, (%r14)
  45af28:      	je	0x45af33 <vize_l4::lang::tsrx::dom::module+0x3003>
  45af2a:      	movq	%rbp, %rdi
  45af2d:      	callq	*0xa9475(%rip)          # 0x5043a8 <writev+0x5043a8>
  45af33:      	movq	%r13, %rdi
  45af36:      	callq	0x4dee70 <_Unwind_Resume@plt>
  45af3b:      	callq	*0xa9517(%rip)          # 0x504458 <writev+0x504458>
  45af41:      	movq	%rax, %r13
  45af44:      	testq	%rbx, %rbx
  45af47:      	je	0x45af67 <vize_l4::lang::tsrx::dom::module+0x3037>
  45af49:      	addq	$0x120, %r14            # imm = 0x120
  45af50:      	negq	%rbx
  45af53:      	movq	%r14, %rdi
  45af56:      	callq	0x4b3b30 <core::ptr::drop_glue::<vize_l2::lang::tsrx::TsrxRegion> (.llvm.4686039044667175906)>
  45af5b:      	addq	$0x120, %r14            # imm = 0x120
  45af62:      	decq	%rbx
  45af65:      	jne	0x45af53 <vize_l4::lang::tsrx::dom::module+0x3023>
  45af67:      	cmpq	$0x0, 0x108(%rsp)
  45af70:      	je	0x45b031 <vize_l4::lang::tsrx::dom::module+0x3101>
  45af76:      	movq	%rbp, %rdi
  45af79:      	callq	*0xa9429(%rip)          # 0x5043a8 <writev+0x5043a8>
  45af7f:      	jmp	0x45b031 <vize_l4::lang::tsrx::dom::module+0x3101>
  45af84:      	callq	*0xa94ce(%rip)          # 0x504458 <writev+0x504458>
  45af8a:      	jmp	0x45af8c <vize_l4::lang::tsrx::dom::module+0x305c>
  45af8c:      	movq	%rax, %r13
  45af8f:      	cmpb	$-0x28, 0x137(%rsp)
  45af97:      	je	0x45afb8 <vize_l4::lang::tsrx::dom::module+0x3088>
  45af99:      	cmpq	$0x0, 0x270(%rsp)
  45afa2:      	je	0x45b031 <vize_l4::lang::tsrx::dom::module+0x3101>
  45afa8:      	movq	0x278(%rsp), %rdi
  45afb0:      	callq	*0xa93f2(%rip)          # 0x5043a8 <writev+0x5043a8>
  45afb6:      	jmp	0x45b031 <vize_l4::lang::tsrx::dom::module+0x3101>
  45afb8:      	movq	0x120(%rsp), %rdi
  45afc0:      	callq	*0xa93e2(%rip)          # 0x5043a8 <writev+0x5043a8>
  45afc6:      	cmpq	$0x0, 0x270(%rsp)
  45afcf:      	jne	0x45afa8 <vize_l4::lang::tsrx::dom::module+0x3078>
  45afd1:      	jmp	0x45b031 <vize_l4::lang::tsrx::dom::module+0x3101>
  45afd3:      	movq	%rax, %r13
  45afd6:      	movb	$0x1, %bl
  45afd8:      	cmpb	$-0x28, 0x57(%rsp)
  45afdd:      	je	0x45b053 <vize_l4::lang::tsrx::dom::module+0x3123>
  45afdf:      	leaq	0x360(%rsp), %rdi
  45afe7:      	callq	0x4504b0 <core::ptr::drop_glue::<vize_l4::targets::dom::artifact::entry::DomEmit>>
  45afec:      	leaq	0x620(%rsp), %rdi
  45aff4:      	callq	0x450190 <core::ptr::drop_glue::<vize_l2::analysis::pass_facts::L2Analyses>>
  45aff9:      	leaq	0x440(%rsp), %rdi
  45b001:      	callq	0x450030 <core::ptr::drop_glue::<vize_l1_to_l2::lower::Lowered>>
  45b006:      	leaq	0x5d0(%rsp), %rdi
  45b00e:      	callq	0x4504f0 <core::ptr::drop_glue::<vize_l4::targets::dom::artifact::options::BindingTable>>
  45b013:      	testb	%bl, %bl
  45b015:      	je	0x45b024 <vize_l4::lang::tsrx::dom::module+0x30f4>
  45b017:      	leaq	0x318(%rsp), %rdi
  45b01f:      	callq	0x4502d0 <core::ptr::drop_glue::<vize_l4::lang::tsrx::names::Names>>
  45b024:      	leaq	0xd8(%rsp), %rdi
  45b02c:      	callq	0x4bb140 <<alloc::vec::into_iter::IntoIter<vize_l2::lang::tsrx::TsrxRegion> as core::ops::drop::Drop>::drop>
  45b031:      	leaq	0xb0(%rsp), %rdi
  45b039:      	callq	0x44fbf0 <core::ptr::drop_glue::<alloc::vec::Vec<(vize_l4::lang::tsrx::names::Names, compact_str::CompactString)>>>
  45b03e:      	leaq	0x240(%rsp), %rdi
  45b046:      	callq	0x44fa40 <core::ptr::drop_glue::<alloc::vec::Vec<vize_l4::lang::tsrx::component::Component>>>
  45b04b:      	movq	%r13, %rdi
  45b04e:      	callq	0x4dee70 <_Unwind_Resume@plt>
  45b053:      	movq	0x40(%rsp), %rdi
  45b058:      	callq	*0xa934a(%rip)          # 0x5043a8 <writev+0x5043a8>
  45b05e:      	jmp	0x45afdf <vize_l4::lang::tsrx::dom::module+0x30af>
  45b063:      	callq	*0xa93ef(%rip)          # 0x504458 <writev+0x504458>
